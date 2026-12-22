export type ShareOutcome = "ok" | "cancel" | "fail" | "unsupported";

type ImageShareMenu = (options: {
  path: string;
  filePath: string;
  success: () => void;
  fail: (error: unknown) => void;
}) => void;

/** 微信图片分享菜单接收已导出的本地文件。用户主动取消时，页面无需显示失败提示。 */
export async function shareExportedImage(filePath: string): Promise<ShareOutcome> {
  const { wx } = globalThis as typeof globalThis & { wx?: { showShareImageMenu?: ImageShareMenu } };
  if (typeof wx?.showShareImageMenu !== "function" || !filePath) return "unsupported";
  const share = wx.showShareImageMenu;
  try {
    await new Promise<void>((resolve, reject) => {
      share.call(wx, { path: filePath, filePath, success: resolve, fail: reject });
    });
    return "ok";
  } catch (error) {
    const message = (error as { errMsg?: string })?.errMsg || (error as Error)?.message || error;
    return /cancel|取消/i.test(String(message)) ? "cancel" : "fail";
  }
}
