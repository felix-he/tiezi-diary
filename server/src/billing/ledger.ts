/** AI 回合费用账本：pending 预约、按上海自然日汇总 30 天费用与当日轮次。 */
import { addDaysYmd, shanghaiYmd } from "../admin-time";
import { getDb } from "../db";
import { cachedTokensFromUsage } from "./pricing";
import type { ActualUsage, ChargeStatus, PlanKind } from "./types";

export type ChargeRow = {
  id: number;
  user_id: number;
  operation_id: string;
  thread_id: string;
  day: string;
  model: string;
  plan: string;
  trial_pack_id: number | null;
  status: string;
  reserved_nanos: number;
  charged_nanos: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  image_count: number;
  outcome: string;
  created_at: string;
  settled_at: string | null;
};

export type InsertPendingCharge = {
  userId: number;
  operationId: string;
  threadId: string;
  day: string;
  model: string;
  plan: PlanKind;
  trialPackId: number | null;
  reservedNanos: number;
  imageCount: number;
  createdAt: string;
};

/** 读取账本行。 */
export function getChargeById(id: number): ChargeRow | undefined {
  return getDb().prepare("SELECT * FROM ai_turn_charges WHERE id = ?").get(id) as ChargeRow | undefined;
}

/** 当前用户未结算预约。 */
export function getPendingCharge(userId: number): ChargeRow | undefined {
  return getDb()
    .prepare("SELECT * FROM ai_turn_charges WHERE user_id = ? AND status = 'pending'")
    .get(userId) as ChargeRow | undefined;
}

/** 最近一次该操作的预约，用于重试时沿用体验包。 */
export function latestChargeForTurn(userId: number, operationId: string): ChargeRow | undefined {
  return getDb()
    .prepare(
      "SELECT * FROM ai_turn_charges WHERE user_id = ? AND operation_id = ? ORDER BY id DESC LIMIT 1"
    )
    .get(userId, operationId) as ChargeRow | undefined;
}

/** 写入 pending 预约；唯一约束冲突由调用方映射。 */
export function insertPendingCharge(input: InsertPendingCharge): number {
  const inserted = getDb()
    .prepare(
      `INSERT INTO ai_turn_charges
       (user_id, operation_id, thread_id, day, model, plan, trial_pack_id, status,
        reserved_nanos, charged_nanos, input_tokens, cached_input_tokens, output_tokens,
        image_count, outcome, created_at, settled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, 0, 0, 0, 0, ?, '', ?, NULL)`
    )
    .run(
      input.userId,
      input.operationId,
      input.threadId,
      input.day,
      input.model,
      input.plan,
      input.trialPackId,
      input.reservedNanos,
      input.imageCount,
      input.createdAt
    );
  return inserted.lastInsertRowid;
}

/** 将 pending 行结算为实际用量；已结算行返回 false。 */
export function settleChargeRow(
  chargeId: number,
  input: {
    chargedNanos: number;
    usage?: ActualUsage;
    imageCount: number;
    outcome: string;
    settledAt: string;
  }
): boolean {
  const usage = input.usage;
  const inputTokens =
    usage && typeof usage.inputTokens === "number" ? Math.max(0, Math.trunc(usage.inputTokens)) : 0;
  const cachedInputTokens = cachedTokensFromUsage(usage);
  const outputTokens =
    usage && typeof usage.outputTokens === "number" ? Math.max(0, Math.trunc(usage.outputTokens)) : 0;
  const updated = getDb()
    .prepare(
      `UPDATE ai_turn_charges
       SET status = 'settled', charged_nanos = ?, input_tokens = ?, cached_input_tokens = ?,
           output_tokens = ?, image_count = ?, outcome = ?, settled_at = ?
       WHERE id = ? AND status = 'pending'`
    )
    .run(
      input.chargedNanos,
      inputTokens,
      cachedInputTokens,
      outputTokens,
      Math.max(0, Math.trunc(input.imageCount || 0)),
      input.outcome,
      input.settledAt,
      chargeId
    );
  return updated.changes > 0;
}

/** 模型调用前失败时撤销 pending 预约，不计入费用。 */
export function deletePendingCharge(chargeId: number): boolean {
  const updated = getDb()
    .prepare("DELETE FROM ai_turn_charges WHERE id = ? AND status = 'pending'")
    .run(chargeId);
  return updated.changes > 0;
}

/** 上海自然日窗口起点（含当天共 30 天）。 */
export function shanghaiCycleStartYmd(now = new Date()): string {
  return addDaysYmd(shanghaiYmd(now), -29);
}

/** 近 30 个上海自然日已结算费用之和，禁止用 created_at 滚动 30*24h。 */
export function sumSettledCostNanos(userId: number, now = new Date()): number {
  const start = shanghaiCycleStartYmd(now);
  const end = shanghaiYmd(now);
  const row = getDb()
    .prepare(
      `SELECT COALESCE(SUM(charged_nanos), 0) AS n
       FROM ai_turn_charges
       WHERE user_id = ? AND status = 'settled' AND day >= ? AND day <= ?`
    )
    .get(userId, start, end) as { n: number } | undefined;
  return Number(row?.n) || 0;
}

/** 上海当日已占用的对话轮次：按 operation_id 去重，含 pending。 */
export function countDailyTalkTurns(userId: number, day: string, plan: PlanKind): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(DISTINCT operation_id) AS n
       FROM ai_turn_charges
       WHERE user_id = ? AND day = ? AND plan = ?`
    )
    .get(userId, day, plan) as { n: number } | undefined;
  return Number(row?.n) || 0;
}

/** 用户终身已结算实扣纳元之和。 */
export function sumUserLifetimeSettledNanos(userId: number): number {
  const row = getDb()
    .prepare(
      `SELECT COALESCE(SUM(charged_nanos), 0) AS n
       FROM ai_turn_charges
       WHERE user_id = ? AND status = 'settled'`
    )
    .get(userId) as { n: number } | undefined;
  return Number(row?.n) || 0;
}

/** 上海自然日窗口内全站已结算实扣纳元；startYmd 为空表示不限起点。 */
export function sumSettledCostNanosInDays(startYmd: string | null, endYmd: string): number {
  const row =
    startYmd == null
      ? (getDb()
          .prepare(
            `SELECT COALESCE(SUM(charged_nanos), 0) AS n
             FROM ai_turn_charges
             WHERE status = 'settled' AND day <= ?`
          )
          .get(endYmd) as { n: number } | undefined)
      : (getDb()
          .prepare(
            `SELECT COALESCE(SUM(charged_nanos), 0) AS n
             FROM ai_turn_charges
             WHERE status = 'settled' AND day >= ? AND day <= ?`
          )
          .get(startYmd, endYmd) as { n: number } | undefined);
  return Number(row?.n) || 0;
}

export type AiCostDayGroup = {
  day: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  imageCount: number;
  costNanos: number;
  costYuan: number;
};

export type AiCostUserGroup = {
  userId: number;
  nick: string;
  openidMasked: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  imageCount: number;
  costNanos: number;
  costYuan: number;
};

/** 已结算账本按上海业务日汇总。 */
export function summarizeSettledAiCostByDay(
  startYmd: string | null,
  endYmd: string,
  toYuan: (nanos: number) => number
): AiCostDayGroup[] {
  const rows = (
    startYmd == null
      ? getDb()
          .prepare(
            `SELECT day,
                    COUNT(*) AS turns,
                    COALESCE(SUM(input_tokens), 0) AS input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS output_tokens,
                    COALESCE(SUM(image_count), 0) AS image_count,
                    COALESCE(SUM(charged_nanos), 0) AS charged_nanos
             FROM ai_turn_charges
             WHERE status = 'settled' AND day <= ?
             GROUP BY day
             ORDER BY day DESC`
          )
          .all(endYmd)
      : getDb()
          .prepare(
            `SELECT day,
                    COUNT(*) AS turns,
                    COALESCE(SUM(input_tokens), 0) AS input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS output_tokens,
                    COALESCE(SUM(image_count), 0) AS image_count,
                    COALESCE(SUM(charged_nanos), 0) AS charged_nanos
             FROM ai_turn_charges
             WHERE status = 'settled' AND day >= ? AND day <= ?
             GROUP BY day
             ORDER BY day DESC`
          )
          .all(startYmd, endYmd)
  ) as {
    day: string;
    turns: number;
    input_tokens: number;
    output_tokens: number;
    image_count: number;
    charged_nanos: number;
  }[];
  return rows.map((row) => {
    const costNanos = Number(row.charged_nanos) || 0;
    return {
      day: String(row.day),
      turns: Number(row.turns) || 0,
      inputTokens: Number(row.input_tokens) || 0,
      outputTokens: Number(row.output_tokens) || 0,
      imageCount: Number(row.image_count) || 0,
      costNanos,
      costYuan: toYuan(costNanos),
    };
  });
}

/** 已结算账本按用户汇总，费用从高到低。 */
export function summarizeSettledAiCostByUser(
  startYmd: string | null,
  endYmd: string,
  toYuan: (nanos: number) => number
): Omit<AiCostUserGroup, "nick" | "openidMasked">[] {
  const rows = (
    startYmd == null
      ? getDb()
          .prepare(
            `SELECT user_id,
                    COUNT(*) AS turns,
                    COALESCE(SUM(input_tokens), 0) AS input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS output_tokens,
                    COALESCE(SUM(image_count), 0) AS image_count,
                    COALESCE(SUM(charged_nanos), 0) AS charged_nanos
             FROM ai_turn_charges
             WHERE status = 'settled' AND day <= ?
             GROUP BY user_id
             ORDER BY charged_nanos DESC, user_id ASC`
          )
          .all(endYmd)
      : getDb()
          .prepare(
            `SELECT user_id,
                    COUNT(*) AS turns,
                    COALESCE(SUM(input_tokens), 0) AS input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS output_tokens,
                    COALESCE(SUM(image_count), 0) AS image_count,
                    COALESCE(SUM(charged_nanos), 0) AS charged_nanos
             FROM ai_turn_charges
             WHERE status = 'settled' AND day >= ? AND day <= ?
             GROUP BY user_id
             ORDER BY charged_nanos DESC, user_id ASC`
          )
          .all(startYmd, endYmd)
  ) as {
    user_id: number;
    turns: number;
    input_tokens: number;
    output_tokens: number;
    image_count: number;
    charged_nanos: number;
  }[];
  return rows.map((row) => {
    const costNanos = Number(row.charged_nanos) || 0;
    return {
      userId: Number(row.user_id),
      turns: Number(row.turns) || 0,
      inputTokens: Number(row.input_tokens) || 0,
      outputTokens: Number(row.output_tokens) || 0,
      imageCount: Number(row.image_count) || 0,
      costNanos,
      costYuan: toYuan(costNanos),
    };
  });
}

export type { ChargeStatus };
