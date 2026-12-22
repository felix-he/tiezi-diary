/** 同步当前账号的代笔风格。 */
import type { PenStyle } from "@/contracts";
import { apiRequest, hasSession, isRecord } from "./api";
import { currentAccount, patchProfile } from "@/data/store";

/** 校验服务端确认的代笔选项。 */
function isPenStyleResponse(value: unknown): value is { penStyle: PenStyle } {
  return (
    isRecord(value) &&
    (value.penStyle === "gentle" ||
      value.penStyle === "sharp" ||
      value.penStyle === "quiet")
  );
}

const styleUpdates = new Map<string, { latest: PenStyle; result: Promise<boolean> }>();

/** 只写回当前账号服务端已确认的值，供后续请求失败时恢复。 */
async function savePenStyle(account: string, style: PenStyle): Promise<boolean> {
  try {
    const { penStyle } = await apiRequest({
      path: "/api/me/preferences",
      method: "PUT",
      data: { penStyle: style },
      validate: isPenStyleResponse,
    });
    if (currentAccount() !== account) return false;
    patchProfile({ penStyle });
    return penStyle === style;
  } catch {
    return false;
  }
}

/** 同一账号串行提交。请求在途时合并点选，只补发最后一次选择。 */
async function submitPenStyles(account: string, style: PenStyle): Promise<boolean> {
  try {
    while (currentAccount() === account && hasSession()) {
      const saved = await savePenStyle(account, style);
      const latest = styleUpdates.get(account)?.latest;
      if (!latest || latest === style) return saved;
      style = latest;
    }
    return false;
  } finally {
    styleUpdates.delete(account);
  }
}

/** 合并账号内的快速重复点选。 */
export function patchPenStyle(style: PenStyle): Promise<boolean> {
  const account = currentAccount();
  if (!account || !hasSession()) return Promise.resolve(false);
  const pending = styleUpdates.get(account);
  if (pending) {
    pending.latest = style;
    return pending.result;
  }
  const result = submitPenStyles(account, style);
  styleUpdates.set(account, { latest: style, result });
  return result;
}
