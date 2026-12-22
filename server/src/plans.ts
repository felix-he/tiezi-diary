/** 账号档位限额：业务只读此模块，不在路由写死数字。 */

export type PlanKind = "daily" | "train" | "own";

export type PlanLimits = {
  kind: PlanKind;
  photoCap: number | null;
  /** 铁子重写上限（不含首次保存）。 */
  rewriteCap: number | null;
};

/** 启动种子；运行中限额以 plan_tier_limits 表为准。 */
export const DEFAULT_TIER_LIMITS = {
  daily: { photoCap: 9, rewriteCap: 5 },
  train: { photoCap: 24, rewriteCap: 15 },
} as const;

export function isPlanKind(value: unknown): value is PlanKind {
  return value === "daily" || value === "train" || value === "own";
}

export function photoLimitMessage(cap: number): string {
  return `今天我看满 ${cap} 张了。这一页还能写、能改、能分享。想再让我看照片，要等明天，或换一档。`;
}

export function rewriteLimitMessage(): string {
  return "今天的重写次数已用完。已保存的日记仍可查看和分享。";
}
