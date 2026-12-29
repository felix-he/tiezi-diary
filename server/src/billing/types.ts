/** 计费授权、预约、结算、体验包、计价与限额错误类型。 */

export type PlanKind = "daily" | "train" | "own";

export type PlanLimitKind = "photo" | "rewrite" | "trial" | "talk" | "cost";

export type BillingAction = "talk" | "photo";

export type ChargeStatus = "pending" | "settled";

export type EntitlementKind = "own" | "train" | "trial" | "none";

export type PlanLimitPayload = {
  error: "plan_limit";
  kind: PlanLimitKind;
  message: string;
};

/** 路由层统一映射为 HTTP 403 plan_limit，小程序展示 message。 */
export class PlanLimitError extends Error {
  readonly status = 403;
  readonly payload: PlanLimitPayload;

  /** 同时提供客户端可展示的提示与可判断的额度类型。 */
  constructor(kind: PlanLimitKind, message: string) {
    super(message);
    this.name = "PlanLimitError";
    this.payload = { error: "plan_limit", kind, message };
  }
}

export type AuthorizeUsageInput = {
  userId: number;
  action: BillingAction;
  imageCount: number;
  estimatedTextChars: number;
  turnId: string;
  threadId?: string;
  /** 本轮新锁定照片张数；缺省时与 imageCount 相同。 */
  quotaImageCount?: number;
  /** 已保存原话的失败重试：不再扣照片/对话，仍要锁与费用预检。 */
  isRetry?: boolean;
};

export type UsageReservation = {
  reservationId: number;
  userId: number;
  turnId: string;
  reservedNanos: number;
  plan: PlanKind;
  trialPackId: number | null;
  isRetry: boolean;
  imageCount: number;
  quotaImageCount: number;
};

export type ActualUsage = {
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheReadTokens?: number;
  inputTokenDetails?: { cacheReadTokens?: number };
  outputTokens?: number;
  imageCount?: number;
};

export type SettleUsageInput = {
  reservationId: number;
  actualUsage?: ActualUsage;
  status: string;
};

export type TrialPackConfig = {
  autoGrantNewUser: boolean;
  validDays: number;
  photoQuota: number;
  talkQuota: number;
  costCapNanos: number;
  note: string;
  updatedAt: string;
};

export type TrialPackTemplate = {
  id: number;
  name: string;
  note: string;
  validDays: number;
  photoQuota: number;
  talkQuota: number;
  costCapNanos: number;
  costCapYuan: number;
  enabled: boolean;
  grantedCount: number;
  createdAt: string;
  updatedAt: string;
};

export type GrantTrialPackInput = {
  useDefault?: boolean;
  templateId?: number;
  validDays?: number;
  photoQuota?: number;
  talkQuota?: number;
  costCapNanos?: number;
  note?: string;
};

export type EntitlementGrant =
  | { kind: "trial_pack"; userId: number; pack: GrantTrialPackInput }
  | { kind: "train"; userId: number; expiresAt: string | null }
  | { kind: "own"; userId: number };

export type ResolvedEntitlement = {
  kind: EntitlementKind;
  plan: PlanKind;
  trialPackId: number | null;
};

/** 价格常量：纳元/token 与图片按张估算，禁止把图片载荷算进文本。 */
export type PricingRates = {
  cachedInputNanosPerToken: number;
  uncachedInputNanosPerToken: number;
  outputNanosPerToken: number;
  photoEstimateTokens: number;
  maxOutputEstimateTokens: number;
  textEstimateTokensPerChar: number;
};
