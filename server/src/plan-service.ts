/**
 * 用户档位解析、当日用量与照片/重写门禁。
 * 「今天」为上海日历日，与 plan_usage.day 一致。
 * 日常档仍受每日照片/重写上限约束，AI 对话另受体验包约束。
 */
import { shanghaiYmd } from "./admin-time";
import { getDb, nowIso } from "./db";
import {
  isPlanKind,
  photoLimitMessage,
  rewriteLimitMessage,
  type PlanKind,
  type PlanLimits,
} from "./plans";
import { PlanLimitError } from "./billing/types";
import { limitsForEffectiveKind, seedPlanTierLimitsIfNeeded } from "./plan-tier-config";

export { PlanLimitError };

type UserPlanRow = {
  plan: string | null;
  expires_at: string | null;
};

type UsageRow = {
  photos: number;
  body_writes: number;
};

type PlanUsageSnapshot = {
  limits: PlanLimits;
  /** 管理端/内部；小程序不展示 own 档名时可省略。 */
  plan: PlanKind;
  expiresAt: string | null;
  photos: {
    limit: number | null;
    used: number;
    remaining: number | null;
  };
  body: {
    saveUsed: boolean;
    rewriteLimit: number | null;
    rewriteUsed: number;
    rewriteRemaining: number | null;
  };
};

/** 无有效配置或勤练已到期时使用日常档。 */
function resolveStoredPlan(row: UserPlanRow | undefined, now = new Date()): PlanKind {
  if (row?.plan === "self") return "own";
  if (!row || !isPlanKind(row.plan)) return "daily";
  if (row.plan === "train" && row.expires_at) {
    const exp = new Date(row.expires_at);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() <= now.getTime()) {
      return "daily";
    }
  }
  return row.plan;
}

/** 列表通过联表提供档位，单用户请求复用同一过期判断。 */
export function planFieldsFromRow(row: UserPlanRow | undefined, now = new Date()) {
  const plan = resolveStoredPlan(row, now);
  return { plan, expiresAt: plan === "train" && row?.expires_at ? row.expires_at : null };
}

/** 读取账号当前生效档位与可选到期时间。 */
export function adminUserPlanFields(userId: number, now = new Date()) {
  const row = getDb()
    .prepare("SELECT plan, expires_at FROM user_plans WHERE user_id = ?")
    .get(userId) as UserPlanRow | undefined;
  return planFieldsFromRow(row, now);
}

/** 从最新后台配置读取当前档位的限额。 */
function effectivePlanForUser(userId: number, now: Date): PlanLimits {
  seedPlanTierLimitsIfNeeded();
  return limitsForEffectiveKind(adminUserPlanFields(userId, now).plan);
}

/** 在第一次读取或计次时初始化该上海日的用量。 */
function getOrCreateUsage(userId: number, day = shanghaiYmd()): UsageRow {
  const db = getDb();
  const row = db
    .prepare("SELECT photos, body_writes FROM plan_usage WHERE user_id = ? AND day = ?")
    .get(userId, day) as UsageRow | undefined;
  if (row) return { photos: Number(row.photos) || 0, body_writes: Number(row.body_writes) || 0 };
  db.prepare(
    "INSERT INTO plan_usage (user_id, day, photos, body_writes) VALUES (?, ?, 0, 0)"
  ).run(userId, day);
  return { photos: 0, body_writes: 0 };
}

/** 只读当日用量，预检阶段不产生写操作。 */
export function readPlanUsage(userId: number, day = shanghaiYmd()): UsageRow {
  const row = getDb()
    .prepare("SELECT photos, body_writes FROM plan_usage WHERE user_id = ? AND day = ?")
    .get(userId, day) as UsageRow | undefined;
  return {
    photos: Number(row?.photos) || 0,
    body_writes: Number(row?.body_writes) || 0,
  };
}

/** 将已用次数和最新档位换算成客户端可读的余额。 */
function getPlanUsageSnapshot(userId: number, now: Date): PlanUsageSnapshot {
  seedPlanTierLimitsIfNeeded();
  const { plan, expiresAt } = adminUserPlanFields(userId, now);
  const limits = limitsForEffectiveKind(plan);
  const usage = getOrCreateUsage(userId, shanghaiYmd(now));
  const photoLimit = limits.photoCap;
  const rewriteLimit = limits.rewriteCap;
  const rewriteUsed = usage.body_writes > 0 ? usage.body_writes - 1 : 0;
  return {
    limits,
    plan,
    expiresAt,
    photos: {
      limit: photoLimit,
      used: usage.photos,
      remaining:
        photoLimit == null ? null : Math.max(0, photoLimit - usage.photos),
    },
    body: {
      saveUsed: usage.body_writes >= 1,
      rewriteLimit,
      rewriteUsed,
      rewriteRemaining:
        rewriteLimit == null ? null : Math.max(0, rewriteLimit - rewriteUsed),
    },
  };
}

/** 更新后台设置，日常档通过删除显式设置恢复。 */
export function setUserPlan(
  userId: number,
  plan: PlanKind,
  expiresAt: string | null
): void {
  const db = getDb();
  const exist = db.prepare("SELECT user_id FROM user_plans WHERE user_id = ?").get(userId);
  const updated = nowIso();
  if (plan === "daily") {
    if (exist) {
      db.prepare("DELETE FROM user_plans WHERE user_id = ?").run(userId);
    }
    return;
  }
  const exp =
    plan === "train" && expiresAt ? expiresAt : null;
  if (exist) {
    db.prepare("UPDATE user_plans SET plan = ?, expires_at = ?, updated_at = ? WHERE user_id = ?").run(
      plan,
      exp,
      updated,
      userId
    );
  } else {
    db.prepare(
      "INSERT INTO user_plans (user_id, plan, expires_at, updated_at) VALUES (?, ?, ?, ?)"
    ).run(userId, plan, exp, updated);
  }
}

/** 全部用户按当前生效档位合计（勤练已过期计为日常）。 */
export function effectivePlanTierCounts(now = new Date()): {
  daily: number;
  train: number;
  own: number;
} {
  const db = getDb();
  const total = Number((db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n) || 0;
  const nowIso = now.toISOString();
  const own =
    Number((db.prepare("SELECT COUNT(*) AS n FROM user_plans WHERE plan = 'own'").get() as { n: number }).n) ||
    0;
  const train =
    Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM user_plans WHERE plan = 'train' AND (expires_at IS NULL OR expires_at > ?)"
          )
          .get(nowIso) as { n: number }
      ).n
    ) || 0;
  const daily = Math.max(0, total - own - train);
  return { daily, train, own };
}

/** 本轮新图必须整体落在剩余额度内。 */
function assertPhotoBatch(limits: PlanLimits, used: number, incoming: number): void {
  if (limits.photoCap == null || incoming <= 0) return;
  if (used + incoming > limits.photoCap) {
    throw new PlanLimitError("photo", photoLimitMessage(limits.photoCap));
  }
}

/** 预检通过后的照片额度扣减；不负责再次判断上限。 */
export function consumePlanPhotos(userId: number, count: number, now = new Date()): void {
  const n = Math.max(0, Math.floor(count));
  if (n <= 0) return;
  const day = shanghaiYmd(now);
  getOrCreateUsage(userId, day);
  getDb()
    .prepare("UPDATE plan_usage SET photos = photos + ? WHERE user_id = ? AND day = ?")
    .run(n, userId, day);
}

/** 在保存用户原话的同一个事务里计入新图；日常与勤练都校验当日照片上限。 */
export function assertAndConsumePhotos(userId: number, count: number, now = new Date()): void {
  const n = Math.max(0, Math.floor(count));
  if (n <= 0) return;
  const limits = effectivePlanForUser(userId, now);
  const usage = readPlanUsage(userId, shanghaiYmd(now));
  assertPhotoBatch(limits, usage.photos, n);
  consumePlanPhotos(userId, n, now);
}

/** 新版仅在模型正文实际入册时计次，调用方与版本写入放在同一事务。 */
export function recordJournalModelWrite(userId: number, now = new Date()): void {
  const plan = adminUserPlanFields(userId, now).plan;
  const limits = limitsForEffectiveKind(plan);
  const day = shanghaiYmd(now);
  const usage = getOrCreateUsage(userId, day);
  if (plan !== "own" && limits.rewriteCap !== null && usage.body_writes > limits.rewriteCap) {
    throw new PlanLimitError("rewrite", rewriteLimitMessage());
  }
  getDb().prepare("UPDATE plan_usage SET body_writes = body_writes + 1 WHERE user_id=? AND day=?").run(userId, day);
}

/** 小程序可读：不返回 own 档名，无上限用 null。 */
export function clientPlanUsageResponse(userId: number, now = new Date()) {
  const snap = getPlanUsageSnapshot(userId, now);
  const displayPlan = snap.plan === "own" ? "daily" : snap.plan;
  return {
    plan: displayPlan,
    expiresAt: snap.expiresAt,
    photos: snap.photos,
    body: snap.body,
  };
}
