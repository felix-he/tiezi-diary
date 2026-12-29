/** 可插拔权益解析与发放：自用 → 勤练 → 体验包 → 温和拦截。 */
import { shanghaiYmd } from "../admin-time";
import { getDb } from "../db";
import { adminUserPlanFields, readPlanUsage, setUserPlan } from "../plan-service";
import { limitsForEffectiveKind } from "../plan-tier-config";
import { countDailyTalkTurns, sumSettledCostNanos, sumUserLifetimeSettledNanos } from "./ledger";
import { nanosToYuan } from "./pricing";
import {
  getActiveTrialPackForDisplay,
  grantTrialPack,
  summarizeUserTrialPacks,
} from "./trial-packs";
import type { EntitlementGrant, EntitlementKind, PlanKind, ResolvedEntitlement } from "./types";

export type EntitlementResolver = (userId: number, now: Date) => ResolvedEntitlement | null;

export type AdminRemainingQuota = {
  talks: number | null;
  photos: number | null;
  costYuan: number | null;
};

export type AdminUserEntitlement = {
  entitlementKind: EntitlementKind;
  entitlementLabel: string;
  remainingQuota: AdminRemainingQuota;
  entitlementExpiresAt: string | null;
  aiCostYuan: number;
};

const ENTITLEMENT_LABEL: Record<EntitlementKind, string> = {
  own: "自用",
  train: "勤练",
  trial: "体验包",
  none: "无",
};

/** 自用档：只记账，不限额。 */
function resolveOwn(userId: number, now: Date): ResolvedEntitlement | null {
  if (adminUserPlanFields(userId, now).plan !== "own") return null;
  return { kind: "own", plan: "own", trialPackId: null };
}

/** 勤练档：走档位照片/重写/对话/30 天费用上限。 */
function resolveTrain(userId: number, now: Date): ResolvedEntitlement | null {
  if (adminUserPlanFields(userId, now).plan !== "train") return null;
  return { kind: "train", plan: "train", trialPackId: null };
}

const resolvers: EntitlementResolver[] = [resolveOwn, resolveTrain];

/** 注册额外权益解析器，插在自用/勤练之后、体验包之前。 */
export function registerEntitlementResolver(resolver: EntitlementResolver): void {
  resolvers.push(resolver);
}

/** 按优先级解析当前可用权益；日常用户无生效体验包时 kind 为 none。 */
export function resolveEntitlement(userId: number, now = new Date()): ResolvedEntitlement {
  for (const resolver of resolvers) {
    const hit = resolver(userId, now);
    if (hit) return hit;
  }
  const plan: PlanKind = adminUserPlanFields(userId, now).plan;
  const pack = getActiveTrialPackForDisplay(userId, now);
  if (pack) return { kind: "trial", plan, trialPackId: pack.id };
  return { kind: "none", plan, trialPackId: null };
}

/** 发放权益。未来支付/兑换码适配器只调用本函数，业务层不变。 */
export function grantEntitlement(grant: EntitlementGrant) {
  if (grant.kind === "own") {
    setUserPlan(grant.userId, "own", null);
    return { kind: "own" as const, userId: grant.userId };
  }
  if (grant.kind === "train") {
    setUserPlan(grant.userId, "train", grant.expiresAt);
    return { kind: "train" as const, userId: grant.userId, expiresAt: grant.expiresAt };
  }
  const pack = grantTrialPack(grant.userId, grant.pack);
  return { kind: "trial_pack" as const, userId: grant.userId, pack };
}

/** 确认用户行存在，供后台发放前校验。 */
export function userExists(userId: number): boolean {
  return Boolean(getDb().prepare("SELECT id FROM users WHERE id = ?").get(userId));
}

/** 后台用户列表用的权益种类、剩余额度、到期与终身 AI 费用。 */
export function summarizeAdminUserEntitlement(
  userId: number,
  now = new Date()
): AdminUserEntitlement {
  const resolved = resolveEntitlement(userId, now);
  const planFields = adminUserPlanFields(userId, now);
  const packs = summarizeUserTrialPacks(userId, now);
  const aiCostYuan = nanosToYuan(sumUserLifetimeSettledNanos(userId));
  let remainingQuota: AdminRemainingQuota;
  let entitlementExpiresAt: string | null = null;

  if (resolved.kind === "own") {
    remainingQuota = { talks: null, photos: null, costYuan: null };
  } else if (resolved.kind === "train") {
    const limits = limitsForEffectiveKind("train");
    const day = shanghaiYmd(now);
    const talksUsed = countDailyTalkTurns(userId, day, "train");
    const photosUsed = readPlanUsage(userId, day).photos;
    const costUsed = sumSettledCostNanos(userId, now);
    remainingQuota = {
      talks: limits.talkCap == null ? null : Math.max(0, limits.talkCap - talksUsed),
      photos: limits.photoCap == null ? null : Math.max(0, limits.photoCap - photosUsed),
      costYuan:
        limits.cycleCostCapNanos == null
          ? null
          : nanosToYuan(Math.max(0, limits.cycleCostCapNanos - costUsed)),
    };
    entitlementExpiresAt = planFields.expiresAt;
  } else if (resolved.kind === "trial") {
    remainingQuota = {
      talks: packs.talksRemaining,
      photos: packs.photosRemaining,
      costYuan: nanosToYuan(packs.costRemainingNanos),
    };
    entitlementExpiresAt = packs.nextExpiresAt;
  } else {
    remainingQuota = { talks: 0, photos: 0, costYuan: 0 };
  }

  return {
    entitlementKind: resolved.kind,
    entitlementLabel: ENTITLEMENT_LABEL[resolved.kind],
    remainingQuota,
    entitlementExpiresAt,
    aiCostYuan,
  };
}

/** 勤练用户近 30 天费用占用达到阈值或剩余接近 0。 */
export function listHighCostTrainUsers(
  ratio = 0.8,
  now = new Date()
): {
  userId: number;
  nick: string;
  costUsedYuan: number;
  costCapYuan: number;
  ratio: number;
}[] {
  const limits = limitsForEffectiveKind("train");
  const cap = limits.cycleCostCapNanos;
  if (cap == null || cap <= 0) return [];
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.nickname
       FROM users u
       JOIN user_plans p ON p.user_id = u.id
       WHERE p.plan = 'train' AND (p.expires_at IS NULL OR p.expires_at > ?)`
    )
    .all(now.toISOString()) as { id: number; nickname: string }[];
  const out: {
    userId: number;
    nick: string;
    costUsedYuan: number;
    costCapYuan: number;
    ratio: number;
  }[] = [];
  for (const row of rows) {
    const used = sumSettledCostNanos(row.id, now);
    const usedRatio = used / cap;
    if (usedRatio >= ratio || used >= cap) {
      out.push({
        userId: Number(row.id),
        nick: String(row.nickname || "") || "铁子",
        costUsedYuan: nanosToYuan(used),
        costCapYuan: nanosToYuan(cap),
        ratio: Number(usedRatio.toFixed(4)),
      });
    }
  }
  return out;
}
