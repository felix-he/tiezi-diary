/** AI 费用核算：文本 token 与图片张数分开计价，禁止把图片载荷混入文本估算。 */

import type { ActualUsage } from "./types";

export const NANOS_PER_YUAN = 1_000_000_000;
/** 缓存命中输入：¥0.04 / 1M tokens。 */
export const CACHED_INPUT_NANOS_PER_TOKEN = 40;
/** 未命中输入：¥2 / 1M tokens。 */
export const UNCACHED_INPUT_NANOS_PER_TOKEN = 2_000;
/** 输出：¥8 / 1M tokens。 */
export const OUTPUT_NANOS_PER_TOKEN = 8_000;
/** 图片仅按张数估算，禁止把二进制/base64 混入文本 token。 */
export const PHOTO_ESTIMATE_TOKENS = 1_600;
/** 每轮最多输出 2800 tokens，预扣按上限保守准备。 */
export const MAX_OUTPUT_ESTIMATE_TOKENS = 2_800;
/** 纯文字按字符数保守估算为 1.5 token/字。 */
export const TEXT_ESTIMATE_TOKENS_PER_CHAR = 1.5;

export type TurnCostEstimate = {
  textTokens: number;
  photoTokens: number;
  inputTokens: number;
  outputTokens: number;
  reservedNanos: number;
};

export type ChargeUsage = ActualUsage;

/** 非负整数，非法值按 0。 */
function nonNegInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

/** 兼容 AI SDK 的 inputTokenDetails.cacheReadTokens 与扁平字段。 */
export function cachedTokensFromUsage(usage: ChargeUsage | undefined): number {
  if (!usage) return 0;
  return nonNegInt(
    usage.cachedInputTokens ?? usage.cacheReadTokens ?? usage.inputTokenDetails?.cacheReadTokens
  );
}

/** 本轮预扣估算：文本只看纯文字长度，图片只看张数固定 token。 */
export function estimateTurnReservedNanos(input: {
  text?: string;
  estimatedTextChars?: number;
  photoCount?: number;
  imageCount?: number;
}): TurnCostEstimate {
  const textLength =
    typeof input.estimatedTextChars === "number" && Number.isFinite(input.estimatedTextChars)
      ? Math.max(0, Math.trunc(input.estimatedTextChars))
      : typeof input.text === "string"
        ? input.text.length
        : 0;
  const photoCount = Math.max(
    0,
    Math.trunc(Number(input.imageCount ?? input.photoCount) || 0)
  );
  const textTokens = Math.ceil(textLength * TEXT_ESTIMATE_TOKENS_PER_CHAR);
  const photoTokens = photoCount * PHOTO_ESTIMATE_TOKENS;
  const inputTokens = textTokens + photoTokens;
  const outputTokens = MAX_OUTPUT_ESTIMATE_TOKENS;
  const reservedNanos =
    inputTokens * UNCACHED_INPUT_NANOS_PER_TOKEN + outputTokens * OUTPUT_NANOS_PER_TOKEN;
  return { textTokens, photoTokens, inputTokens, outputTokens, reservedNanos };
}

/** 按实际 token 用量折算纳元；缺少缓存命中明细时全部按未命中保守计价。 */
export function costFromUsage(usage: ChargeUsage | undefined): number {
  if (!usage) return 0;
  const inputTokens = nonNegInt(usage.inputTokens);
  const cached = Math.min(inputTokens, cachedTokensFromUsage(usage));
  const uncached = inputTokens - cached;
  const outputTokens = nonNegInt(usage.outputTokens);
  return (
    cached * CACHED_INPUT_NANOS_PER_TOKEN +
    uncached * UNCACHED_INPUT_NANOS_PER_TOKEN +
    outputTokens * OUTPUT_NANOS_PER_TOKEN
  );
}

/** 是否带有任何可用于结算的 token 数值。 */
export function hasNumericUsage(usage: ChargeUsage | undefined): boolean {
  if (!usage) return false;
  return [
    usage.inputTokens,
    usage.cachedInputTokens,
    usage.cacheReadTokens,
    usage.inputTokenDetails?.cacheReadTokens,
    usage.outputTokens,
  ].some((value) => typeof value === "number" && Number.isFinite(value));
}

/** 纳元转元，保留合适精度供后台展示。 */
export function nanosToYuan(nanos: number): number {
  const value = Number(nanos || 0) / NANOS_PER_YUAN;
  return Number.isInteger(value) ? value : Number(value.toFixed(6));
}

/** 元转纳元，非法值返回 null。 */
export function yuanToNanos(raw: unknown): number | null {
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  const nanos = Math.round(n * NANOS_PER_YUAN);
  return Number.isSafeInteger(nanos) ? nanos : null;
}
