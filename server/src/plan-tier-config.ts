/**
 * 日常 / 勤练档位数字：存库，启动缺行时用 plans.ts 默认值种子。
 * 自用不封顶，不进此表。
 */
import { yuanToNanos } from "./billing/pricing";
import { getDb, nowIso } from "./db";
import {
  DEFAULT_TIER_LIMITS,
  type PlanKind,
  type PlanLimits,
} from "./plans";

export type TierKey = "daily" | "train";

export type TierLimitsRow = {
  photoCap: number;
  rewriteCap: number;
  talkCap: number;
  cycleCostCapNanos: number;
  updatedAt: string;
};

export type AdminTierLimitsPayload = {
  daily: { photoCap: number; rewriteCap: number };
  train: {
    photoCap: number;
    rewriteCap: number;
    talkCap: number;
    cycleCostCapNanos: number;
  };
};

/** 写入时可省略勤练对话/费用上限，缺省沿用库中当前值。 */
export type AdminTierLimitsWrite = {
  daily: { photoCap: number; rewriteCap: number };
  train: {
    photoCap: number;
    rewriteCap: number;
    talkCap?: number;
    cycleCostCapNanos?: number;
  };
};

type DbRow = {
  plan: string;
  photo_cap: number;
  rewrite_cap: number;
  talk_cap: number;
  cycle_cost_cap_nanos: number;
  updated_at: string;
};

const TIER_KEYS = ["daily", "train"] as const;

export function seedPlanTierLimitsIfNeeded(): void {
  const db = getDb();
  const ts = nowIso();
  for (const key of TIER_KEYS) {
    const exist = db.prepare("SELECT plan FROM plan_tier_limits WHERE plan = ?").get(key);
    if (exist) continue;
    const def = DEFAULT_TIER_LIMITS[key];
    db.prepare(
      `INSERT INTO plan_tier_limits
       (plan, photo_cap, rewrite_cap, talk_cap, cycle_cost_cap_nanos, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(key, def.photoCap, def.rewriteCap, def.talkCap, def.cycleCostCapNanos, ts);
  }
}

export function tierLimitsRow(plan: TierKey): TierLimitsRow {
  seedPlanTierLimitsIfNeeded();
  const row = getDb()
    .prepare(
      `SELECT plan, photo_cap, rewrite_cap, talk_cap, cycle_cost_cap_nanos, updated_at
       FROM plan_tier_limits WHERE plan = ?`
    )
    .get(plan) as DbRow | undefined;
  return {
    ...capsForRow(plan, row),
    updatedAt: row?.updated_at ?? nowIso(),
  };
}

export function limitsForEffectiveKind(kind: PlanKind): PlanLimits {
  if (kind === "own") {
    return { kind: "own", photoCap: null, rewriteCap: null, talkCap: null, cycleCostCapNanos: null };
  }
  const tier = kind === "train" ? "train" : "daily";
  const row = tierLimitsRow(tier);
  return {
    kind,
    photoCap: row.photoCap,
    rewriteCap: row.rewriteCap,
    talkCap: row.talkCap,
    cycleCostCapNanos: row.cycleCostCapNanos,
  };
}

export function readAdminTierLimits(): AdminTierLimitsPayload {
  seedPlanTierLimitsIfNeeded();
  return readStoredAdminTierLimits();
}

function capsForRow(plan: TierKey, row: DbRow | undefined) {
  if (!row) return { ...DEFAULT_TIER_LIMITS[plan] };
  return {
    photoCap: Number(row.photo_cap),
    rewriteCap: Number(row.rewrite_cap),
    talkCap: Number(row.talk_cap),
    cycleCostCapNanos: Number(row.cycle_cost_cap_nanos),
  };
}

function readStoredAdminTierLimits(): AdminTierLimitsPayload {
  const rows = getDb()
    .prepare(
      `SELECT plan, photo_cap, rewrite_cap, talk_cap, cycle_cost_cap_nanos, updated_at
       FROM plan_tier_limits WHERE plan IN ('daily', 'train')`
    )
    .all() as DbRow[];
  const daily = capsForRow("daily", rows.find((row) => row.plan === "daily"));
  const train = capsForRow("train", rows.find((row) => row.plan === "train"));
  return {
    daily: { photoCap: daily.photoCap, rewriteCap: daily.rewriteCap },
    train: {
      photoCap: train.photoCap,
      rewriteCap: train.rewriteCap,
      talkCap: train.talkCap,
      cycleCostCapNanos: train.cycleCostCapNanos,
    },
  };
}

function parseNonNegInt(raw: unknown): number | null {
  if (typeof raw === "string" && raw.trim() === "") return null;
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

export function parseAdminTierLimitsBody(
  body: unknown
): { ok: true; value: AdminTierLimitsPayload } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "body required" };
  }
  const b = body as Record<string, unknown>;
  const daily = b.daily;
  const train = b.train;
  if (!daily || typeof daily !== "object" || Array.isArray(daily)) {
    return { ok: false, message: "daily required" };
  }
  if (!train || typeof train !== "object" || Array.isArray(train)) {
    return { ok: false, message: "train required" };
  }
  const d = daily as Record<string, unknown>;
  const t = train as Record<string, unknown>;
  const dailyPhoto = parseNonNegInt(d.photoCap);
  const dailyRewrite = parseNonNegInt(d.rewriteCap);
  const trainPhoto = parseNonNegInt(t.photoCap);
  const trainRewrite = parseNonNegInt(t.rewriteCap);
  const currentTrain = tierLimitsRow("train");
  const trainTalk =
    t.talkCap === undefined ? currentTrain.talkCap : parseNonNegInt(t.talkCap);
  let trainCycle: number | null;
  if (t.cycleCostCapNanos !== undefined) {
    trainCycle = parseNonNegInt(t.cycleCostCapNanos);
  } else if (t.cycleCostCapYuan !== undefined) {
    trainCycle = yuanToNanos(t.cycleCostCapYuan);
  } else {
    trainCycle = currentTrain.cycleCostCapNanos;
  }
  if (
    dailyPhoto == null ||
    dailyRewrite == null ||
    trainPhoto == null ||
    trainRewrite == null ||
    trainTalk == null ||
    trainCycle == null
  ) {
    return { ok: false, message: "limits must be non-negative integers" };
  }
  return {
    ok: true,
    value: {
      daily: { photoCap: dailyPhoto, rewriteCap: dailyRewrite },
      train: {
        photoCap: trainPhoto,
        rewriteCap: trainRewrite,
        talkCap: trainTalk,
        cycleCostCapNanos: trainCycle,
      },
    },
  };
}

export function writeAdminTierLimits(payload: AdminTierLimitsWrite): AdminTierLimitsPayload {
  const db = getDb();
  return db.transaction(() => {
    const ts = nowIso();
    const currentTrain = tierLimitsRow("train");
    const upsert = db.prepare(
      `INSERT INTO plan_tier_limits
       (plan, photo_cap, rewrite_cap, talk_cap, cycle_cost_cap_nanos, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(plan) DO UPDATE SET photo_cap = excluded.photo_cap,
         rewrite_cap = excluded.rewrite_cap, talk_cap = excluded.talk_cap,
         cycle_cost_cap_nanos = excluded.cycle_cost_cap_nanos, updated_at = excluded.updated_at`
    );
    for (const key of TIER_KEYS) {
      const part = payload[key];
      const talkCap =
        key === "train"
          ? payload.train.talkCap ?? currentTrain.talkCap
          : DEFAULT_TIER_LIMITS.daily.talkCap;
      const cycle =
        key === "train"
          ? payload.train.cycleCostCapNanos ?? currentTrain.cycleCostCapNanos
          : DEFAULT_TIER_LIMITS.daily.cycleCostCapNanos;
      upsert.run(key, part.photoCap, part.rewriteCap, talkCap, cycle, ts);
    }
    return readStoredAdminTierLimits();
  });
}
