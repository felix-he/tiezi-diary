/** 解析小程序从分享链接进入时的参数。 */

/** 解析启动/分享回流参数（含 compact scene `s,d,u`）。 */
export function parseShareIngress(query: Record<string, unknown> | undefined): {
  fromShare: boolean;
  diaryId: string;
  userId: string;
} {
  const q = query || {};
  const from = String(q.from || "");
  let diaryId = String(q.d || q.diaryId || "");
  let userId = String(q.u || q.userId || "");
  let scene = String(q.scene || "");
  // 部分机型 scene 需 decode；可能是 URL 编码的 s%2C1%2C2
  try {
    if (scene.includes("%")) scene = decodeURIComponent(scene);
  } catch {
    /* keep raw */
  }
  if (scene) {
    const parts = scene.split(",");
    if (parts[0] === "s" || parts[0] === "share") {
      const sid = parts[1] || "";
      diaryId = diaryId || (sid ? (sid.startsWith("d-") ? sid : `d-${sid}`) : "");
      userId = userId || parts[2] || "";
    }
  }
  const fromShare = from === "share" || scene.startsWith("s,") || scene.startsWith("share");
  return { fromShare, diaryId, userId };
}
