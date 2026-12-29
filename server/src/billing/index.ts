/** 计费模块对外 API。业务回合只使用 billingGateway 的三个方法。 */
export { billingGateway, authorizeUsage, settleUsage, releaseUsage } from "./gateway";
export { grantEntitlement, resolveEntitlement, registerEntitlementResolver } from "./entitlements";
export { PlanLimitError } from "./types";
export type {
  ActualUsage,
  AuthorizeUsageInput,
  BillingAction,
  EntitlementGrant,
  PlanLimitKind,
  SettleUsageInput,
  UsageReservation,
} from "./types";
export {
  CACHED_INPUT_NANOS_PER_TOKEN,
  OUTPUT_NANOS_PER_TOKEN,
  PHOTO_ESTIMATE_TOKENS,
  UNCACHED_INPUT_NANOS_PER_TOKEN,
  costFromUsage,
  estimateTurnReservedNanos,
  nanosToYuan,
  yuanToNanos,
} from "./pricing";
export {
  ensureAutoGrantTrialPack,
  getActiveTrialPackForDisplay,
  grantTrialPack,
  listTrialPackTemplates,
  listUserTrialPacks,
  readAdminTrialPackConfig,
  resetTrialPackConfigForTests,
  summarizeUserTrialPacks,
  updateAdminTrialPackConfig,
  createTrialPackTemplate,
  updateTrialPackTemplate,
  deleteTrialPackTemplate,
  listGrantedTrialPacks,
  revokeTrialPack,
  deleteTrialPack,
} from "./trial-packs";
export { initializeBillingSchema } from "./schema";
export { resetUserLocksForTests } from "./concurrency";
export {
  trialCostLimitMessage,
  trialLimitMessage,
  trialPhotoLimitMessage,
  trialTalkLimitMessage,
  trainCostLimitMessage,
  trainTalkLimitMessage,
} from "./gateway";
