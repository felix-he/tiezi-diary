/** 登录前后 LocalUser 比对：换号须先 resetAccountLocalState 再 pull。 */
import type { LocalUser } from "@/seed/types";

export type IdentityKind = "fresh" | "bind" | "same" | "switch";

/** 同一个微信身份可能更换 UID。只有本次离线游客才沿用 UID。 */
export function accountScope(user: LocalUser | null | undefined): string {
  return user?.openid ? `wx:${user.openid}` : user?.userId ?? "";
}

export function isGuestUserId(userId: string): boolean {
  return userId.startsWith("u-");
}

/** 比较前后 LocalUser，返回 fresh/bind/same/switch。 */
export function detectIdentity(
  prev: LocalUser | null | undefined,
  next: LocalUser
): IdentityKind {
  if (!prev?.userId) return "fresh";
  if (isGuestUserId(prev.userId) && next.openid) return "bind";
  if (prev.openid && next.openid && prev.openid === next.openid) return "same";
  if (accountScope(prev) === accountScope(next)) return "same";
  return "switch";
}
