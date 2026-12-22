/** 后台 API 脱敏：前 4 + **** + 后 4；短串全部打码。 */
export function maskOpenid(openid: string): string {
  const s = String(openid || "");
  if (s.length <= 8) return "****";
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}
