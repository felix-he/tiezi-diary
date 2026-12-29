/**
 * 业务层唯一入口：授权预约、结算扣减、调用模型前失败回滚。
 * 业务文件不得直接读取体验包表、档位规则或计价公式。
 */
import { shanghaiYmd } from "../admin-time";
import { config } from "../config";
import { getDb } from "../db";
import { JournalError } from "../journal-service";
import { limitsForEffectiveKind } from "../plan-tier-config";
import { adminUserPlanFields, readPlanUsage } from "../plan-service";
import { photoLimitMessage } from "../plans";
import { acquireUserLock, releaseUserLock } from "./concurrency";
import { resolveEntitlement } from "./entitlements";
import {
  countDailyTalkTurns,
  deletePendingCharge,
  getChargeById,
  getPendingCharge,
  insertPendingCharge,
  latestChargeForTurn,
  settleChargeRow,
  sumSettledCostNanos,
} from "./ledger";
import {
  costFromUsage,
  estimateTurnReservedNanos,
  hasNumericUsage,
} from "./pricing";
import {
  addTrialPackCost,
  consumeTrialPackTurn,
  ensureAutoGrantTrialPack,
  selectTrialPackForTurn,
} from "./trial-packs";
import {
  PlanLimitError,
  type ActualUsage,
  type AuthorizeUsageInput,
  type SettleUsageInput,
  type UsageReservation,
} from "./types";

const STALE_PENDING_MS = 5 * 60 * 1000;

/** 无可用体验包时的温和提示。 */
export function trialLimitMessage(): string {
  return "体验包已用完或已到期。历史日记、批注和手动编辑仍可正常使用；需要继续让铁子看照片或聊天，请联系管理员领取体验包。";
}
/** 体验包识图额度用尽时的温和提示。 */
export function trialPhotoLimitMessage(): string {
  return "体验包的识图张数已用完。历史日记和手动编辑仍可正常使用；如需继续看照片，请联系管理员追加体验包。";
}
/** 体验包对话轮次用尽时的温和提示。 */
export function trialTalkLimitMessage(): string {
  return "体验包的对话轮次已用完。历史日记和手动编辑仍可正常使用；如需继续和铁子聊天，请联系管理员追加体验包。";
}
/** 体验包费用额度用尽时的温和提示。 */
export function trialCostLimitMessage(): string {
  return "体验包的 AI 费用额度已用完。历史日记和手动编辑仍可正常使用；如需继续使用 AI，请联系管理员追加体验包。";
}
/** 勤练当日对话轮次用尽时的温和提示。 */
export function trainTalkLimitMessage(cap: number): string {
  return `今天和铁子聊满 ${cap} 轮了，明天再来；历史日记和手动编辑仍可正常使用。`;
}
/** 勤练近 30 个上海自然日费用触顶时的温和提示。 */
export function trainCostLimitMessage(): string {
  return "近 30 天 AI 费用已达勤练档上限，历史日记和手动编辑仍可正常使用。";
}

/** 体验包维度对应的温和提示。 */
export function trialPackErrorMessage(kind: "trial" | "photo" | "talk" | "cost"): string {
  if (kind === "photo") return trialPhotoLimitMessage();
  if (kind === "talk") return trialTalkLimitMessage();
  if (kind === "cost") return trialCostLimitMessage();
  return trialLimitMessage();
}

/** 落账并按需扣体验包；调用方负责是否释放用户锁。 */
function settlePendingCharge(
  row: NonNullable<ReturnType<typeof getChargeById>>,
  usage: ActualUsage | undefined,
  status: string
): boolean {
  if (String(row.status) !== "pending") return false;
  const actual = hasNumericUsage(usage) ? costFromUsage(usage) : undefined;
  const charged = actual ?? (Number(row.reserved_nanos) || 0);
  const imageCount = Number(row.image_count) || 0;
  const nowIsoStr = new Date().toISOString();
  const prior = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM ai_turn_charges
       WHERE user_id = ? AND operation_id = ? AND status = 'settled' AND id != ?`
    )
    .get(row.user_id, row.operation_id, row.id) as { n: number };
  const isRetry = Number(prior?.n) > 0;
  return getDb().transaction(() => {
    const ok = settleChargeRow(Number(row.id), {
      chargedNanos: charged,
      usage,
      imageCount,
      outcome: String(status || "ok"),
      settledAt: nowIsoStr,
    });
    if (!ok) return false;
    if (row.trial_pack_id != null) {
      addTrialPackCost(Number(row.trial_pack_id), charged);
      if (!isRetry && status !== "abandoned") {
        consumeTrialPackTurn(Number(row.trial_pack_id), imageCount);
      }
    }
    return true;
  });
}

/** 超过 5 分钟未结算的 pending 按 reserved_nanos 结算为 abandoned。 */
function resolveStalePending(userId: number, now: Date): void {
  const pending = getPendingCharge(userId);
  if (!pending) return;
  const createdMs = new Date(String(pending.created_at)).getTime();
  const age = Number.isFinite(createdMs) ? now.getTime() - createdMs : Number.POSITIVE_INFINITY;
  if (age > STALE_PENDING_MS) {
    settlePendingCharge(pending, undefined, "abandoned");
    return;
  }
  throw new JournalError(409, "铁子正在回复上一条消息，请稍后重试");
}

/** 日常/勤练仍受当日照片张数上限约束，预检只读不扣减。 */
function assertDailyPhotoCap(userId: number, plan: "daily" | "train" | "own", incoming: number, now: Date): void {
  if (plan === "own" || incoming <= 0) return;
  const limits = limitsForEffectiveKind(plan);
  if (limits.photoCap == null) return;
  const used = readPlanUsage(userId, shanghaiYmd(now)).photos;
  if (used + incoming > limits.photoCap) {
    throw new PlanLimitError("photo", photoLimitMessage(limits.photoCap));
  }
}

/**
 * 获取用户锁、解析权益并做费用预检。
 * 必须在扣照片额度和保存用户原话之前调用；拒绝时不占额度、不落脏消息。
 */
export function authorizeUsage(input: AuthorizeUsageInput): UsageReservation {
  const now = new Date();
  const userId = input.userId;
  acquireUserLock(userId);
  try {
    resolveStalePending(userId, now);
    const isRetry = input.isRetry === true;
    const imageCount = Math.max(0, Math.trunc(input.imageCount || 0));
    const quotaImageCount = Math.max(
      0,
      Math.trunc((input.quotaImageCount ?? (isRetry ? 0 : imageCount)) || 0)
    );
    const estimatedTextChars = Math.max(0, Math.trunc(input.estimatedTextChars || 0));
    const threadId = String(input.threadId || shanghaiYmd(now));
    const day = shanghaiYmd(now);
    const plan = adminUserPlanFields(userId, now).plan;

    if (plan === "daily") {
      ensureAutoGrantTrialPack(userId, now);
    }

    const entitlement = resolveEntitlement(userId, now);
    const estimate = estimateTurnReservedNanos({
      estimatedTextChars,
      imageCount,
    });

    if (!isRetry) {
      assertDailyPhotoCap(userId, plan, quotaImageCount, now);
    }

    let trialPackId: number | null = null;
    if (entitlement.kind === "own") {
      trialPackId = null;
    } else if (entitlement.kind === "train") {
      const limits = limitsForEffectiveKind("train");
      if (!isRetry && limits.talkCap != null) {
        const usedTurns = countDailyTalkTurns(userId, day, "train");
        const alreadyCounted = latestChargeForTurn(userId, input.turnId);
        if (!alreadyCounted && usedTurns >= limits.talkCap) {
          throw new PlanLimitError("talk", trainTalkLimitMessage(limits.talkCap));
        }
      }
      if (limits.cycleCostCapNanos != null) {
        const usedCost = sumSettledCostNanos(userId, now);
        if (usedCost + estimate.reservedNanos > limits.cycleCostCapNanos) {
          throw new PlanLimitError("cost", trainCostLimitMessage());
        }
      }
    } else {
      const preferredPackId = isRetry
        ? latestChargeForTurn(userId, input.turnId)?.trial_pack_id ?? null
        : null;
      const selection = selectTrialPackForTurn({
        userId,
        photoCount: quotaImageCount,
        reservedNanos: estimate.reservedNanos,
        isRetry,
        preferredPackId,
        now,
      });
      if (!selection.ok) {
        throw new PlanLimitError(selection.kind, trialPackErrorMessage(selection.kind));
      }
      trialPackId = Number(selection.pack.id);
    }

    try {
      const chargeId = getDb().transaction(() =>
        insertPendingCharge({
          userId,
          operationId: input.turnId,
          threadId,
          day,
          model: config.deepseekModel,
          plan,
          trialPackId,
          reservedNanos: estimate.reservedNanos,
          imageCount: quotaImageCount,
          createdAt: now.toISOString(),
        })
      );
      return {
        reservationId: chargeId,
        userId,
        turnId: input.turnId,
        reservedNanos: estimate.reservedNanos,
        plan,
        trialPackId,
        isRetry,
        imageCount,
        quotaImageCount,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as { errcode?: number; code?: string | number })?.errcode;
      if (
        code === 2067 ||
        code === 1555 ||
        /UNIQUE constraint failed/i.test(message) ||
        /ai_turn_charges\.user_id/i.test(message)
      ) {
        throw new JournalError(409, "铁子正在回复上一条消息，请稍后重试");
      }
      throw error;
    }
  } catch (error) {
    releaseUserLock(userId);
    throw error;
  }
}

/**
 * 模型调用结束后按实际 token 与图片张数记账，并扣减体验包。
 * 已调用模型的失败也必须结算；重复结算不会重复扣费。
 */
export function settleUsage(input: SettleUsageInput): boolean {
  const row = getChargeById(input.reservationId);
  if (!row) return false;
  const userId = Number(row.user_id);
  try {
    if (String(row.status) !== "pending") return false;
    return settlePendingCharge(row, input.actualUsage, String(input.status || "ok"));
  } finally {
    releaseUserLock(userId);
  }
}

/** 模型调用前失败时撤销预约并释放用户锁。 */
export function releaseUsage(input: { reservationId: number }): boolean {
  const row = getChargeById(input.reservationId);
  const userId = row ? Number(row.user_id) : null;
  try {
    if (!row || String(row.status) !== "pending") return false;
    return getDb().transaction(() => deletePendingCharge(Number(row.id)));
  } finally {
    if (userId != null) releaseUserLock(userId);
  }
}

/** 业务层可见的计费网关，仅暴露三个方法。 */
export const billingGateway = {
  authorizeUsage,
  settleUsage,
  releaseUsage,
};

export type { ActualUsage, AuthorizeUsageInput, SettleUsageInput, UsageReservation };
