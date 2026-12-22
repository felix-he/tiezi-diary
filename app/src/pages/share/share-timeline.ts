/** 导出版本绑定的分享图，再调起微信图片菜单。 */
import { shareExportedImage } from "@/services/share-bridge";
import { ApiError } from "@/services/api";
import { bindShareSession, exportShareCard, type ShareCardRequest } from "@/services/share-card";

export type ShareTimelineResult =
  | { kind: "ok" }
  | { kind: "cancel" }
  | { kind: "stale" }
  | { kind: "fail"; message: string };

/** 出图成功且仍在原会话时调起微信菜单。 */
export async function shareJournalCardToTimeline(
  opts: ShareCardRequest,
  session: ReturnType<typeof bindShareSession>,
): Promise<ShareTimelineResult> {
  try {
    const outcome = await exportShareCard(opts, session, shareExportedImage);
    if (outcome === "ok") return { kind: "ok" };
    if (outcome === "cancel") return { kind: "cancel" };
    if (outcome === "unsupported") {
      return { kind: "fail", message: "当前环境不能分享" };
    }
    return { kind: "fail", message: "分享没打开" };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) return { kind: "stale" };
    const message = error instanceof Error ? error.message : "分享图没准备好";
    return { kind: "fail", message };
  }
}
