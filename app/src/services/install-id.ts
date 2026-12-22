/** 开发者工具 mock 登录：同安装稳定身份，不随 wx.login code 变化。换号清数据时保留。 */
const INSTALL_ID_KEY = "tiezi.install_id";

export function getOrCreateInstallId(): string {
  try {
    const existing = uni.getStorageSync(INSTALL_ID_KEY);
    if (existing) return String(existing);
    const id = `inst-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    uni.setStorageSync(INSTALL_ID_KEY, id);
    return id;
  } catch {
    return `inst-${Math.random().toString(36).slice(2, 12)}`;
  }
}