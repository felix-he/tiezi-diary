/** 启动和分享回流日志。 */
export function trackQrEnter(payload: {
  source: "app_launch" | "share";
  diaryId?: string;
  referrerUserId?: string;
}): void {
  let userId: string | undefined;
  try {
    const raw = uni.getStorageSync("tiezi.user") as { userId?: string } | string;
    if (raw && typeof raw === "object") userId = raw.userId;
  } catch {
    /* ignore */
  }
  // eslint-disable-next-line no-console
  console.log("[track:placeholder]", "qr_enter", { ...payload, userId });
}
