/** 账号身份和当前设备档案的持久化。 */
import { reactive } from "vue";
import type { LocalUser, UserProfile } from "@/seed/types";

export const KEY = { profile: "tiezi.profile", user: "tiezi.user", gate: "tiezi.gate_done" } as const;

const DEFAULT_PROFILE: UserProfile = { nick: "铁子", years: "", goal: "", streakDays: 0, encourageCount: 0 };
export const accountState = reactive({ user: null as LocalUser | null, profile: { ...DEFAULT_PROFILE } });
let ready = false;

/** 读取本机档案，失败时由下一次登录或读取重试。 */
export function ensureAccountCache(): boolean {
  if (ready) return true;
  try {
    const user = uni.getStorageSync(KEY.user) as LocalUser | "" | undefined;
    const profile = uni.getStorageSync(KEY.profile) as Partial<UserProfile> | "" | undefined;
    accountState.user = user || null;
    accountState.profile = { ...DEFAULT_PROFILE, ...(profile || {}) };
    ready = true;
    return true;
  } catch {
    return false;
  }
}

/** 身份落盘后才交给当前应用会话。 */
export function saveUser(user: LocalUser): void {
  ensureAccountCache();
  uni.setStorageSync(KEY.user, { ...user });
  accountState.user = user;
}

/** 换号时清理旧账号的本机引导和展示档案。 */
export function resetAccountLocalState(): void {
  uni.removeStorageSync(KEY.gate);
  uni.removeStorageSync(KEY.profile);
  accountState.profile = { ...DEFAULT_PROFILE };
}

/** 档案无法落盘时保留用户可见反馈。 */
export function persistProfile(profile: UserProfile): void {
  try {
    uni.setStorageSync(KEY.profile, { ...profile });
  } catch {
    uni.showToast({ title: "档案没存上", icon: "none" });
  }
}
