/** 当前身份与本机账号档案的读写入口。 */
import type { LocalUser, UserProfile } from "@/seed/types";
import { accountScope } from "./account-identity";
import { accountState, ensureAccountCache, KEY, persistProfile } from "./account-records";

export { KEY, ensureAccountCache, resetAccountLocalState, saveUser } from "./account-records";

/** 返回已恢复的本机身份，用于登录和离线会话隔离。 */
export function getUser(): LocalUser | null {
  ensureAccountCache();
  return accountState.user;
}

/** 当前读写、异步回执与页面选择使用统一账号标识。 */
export function currentAccount(): string {
  return accountScope(getUser());
}

/** 恢复档案后提供响应式视图。 */
export function getProfile(): UserProfile {
  ensureAccountCache();
  return accountState.profile;
}

/** 用账号确认的档案字段更新本机显示。 */
export function patchProfile(patch: Partial<UserProfile>): void {
  Object.assign(getProfile(), patch);
  persistProfile(accountState.profile);
}

/** 读取当前账号的引导完成状态。 */
export function isGateDone(): boolean {
  return Boolean(uni.getStorageSync(KEY.gate));
}

/** 持久化当前账号的引导完成状态。 */
export function setGateDone(done: boolean): void {
  if (done) uni.setStorageSync(KEY.gate, "1");
  else uni.removeStorageSync(KEY.gate);
}
