/** 以已确认的正式版本生成认证 JPEG，并限制原生导出使用原会话。 */
import { currentAccount } from "@/data/store";
import { ApiError, getToken } from "@/services/api";
import { downloadJournalFile } from "@/services/journal";

export type ShareCardRequest = { layout: "hero" | "strip"; serverId: number; revision: number };

/** 出图、下载和原生菜单绑定用户点击时的账号与登录凭据。 */
export function bindShareSession() {
  const account = currentAccount();
  const token = getToken();
  /** 账户切换后拒绝交付迟到的图片。 */
  const active = () => Boolean(account && token) && currentAccount() === account && getToken() === token;
  return { active };
}

/** 将认证下载生成的本地文件交给预览、相册或原生分享菜单。 */
export async function exportShareCard<T>(
  opts: ShareCardRequest,
  session: ReturnType<typeof bindShareSession>,
  deliver: (filePath: string) => Promise<T> | T,
): Promise<T> {
  if (!session.active()) throw new ApiError(401, "请登录后生成分享卡", "share_session_changed");
  const filePath = await downloadJournalFile(`documents/${opts.serverId}/share?revision=${opts.revision}&layout=${opts.layout}`);
  if (!session.active()) throw new ApiError(401, "请用原账号重新导出", "share_session_changed");
  return deliver(filePath);
}
