import { currentAccount } from "@/data/store";
import { shanghaiDate } from "@/domain/date";
import { fetchPlanUsage, type PlanUsageState } from "@/services/plan-usage";

let cached: { scope: string; photos: PlanUsageState["photos"] } | undefined;
let latestRequest = 0;

function quotaScope(): string | undefined {
  const account = currentAccount();
  return account ? `${account}:${shanghaiDate()}` : undefined;
}

function currentPhotos() {
  return cached && cached.scope === quotaScope() ? cached.photos : undefined;
}

/** 只接受当前账号、上海业务日的最新请求。刷新失败时沿用同一范围内的有效额度。 */
export async function refreshPlanUsage(): Promise<void> {
  const scope = quotaScope();
  const request = ++latestRequest;
  if (!scope) return;
  const usage = await fetchPlanUsage();
  if (usage && request === latestRequest && scope === quotaScope()) {
    cached = { scope, photos: usage.photos };
  }
}

/** 未取得额度或不限张数时返回 null，已用完时返回 0。 */
export function photoRemainingKnown(): number | null {
  const remaining = currentPhotos()?.remaining;
  return remaining == null ? null : Math.max(0, remaining);
}

export function canSendPhotos(count: number): boolean {
  const remaining = photoRemainingKnown();
  return remaining == null || remaining >= count;
}

export function photoLimitUserMessage(): string {
  const cap = currentPhotos()?.limit;
  if (cap == null) return "";
  return `今天我看满 ${cap} 张了。还可以发文字、保存已有动作和分享。想再让我看照片，要等明天，或换一档。`;
}

/** 聊着写保存行左侧短句；未知额度时返回空串，由页面沿用 saveTip。 */
export function photoQuotaLine(): string {
  const remain = photoRemainingKnown();
  if (remain == null) return "";
  if (remain <= 0) return "今天看满";
  return `还能看 ${remain} 张`;
}
