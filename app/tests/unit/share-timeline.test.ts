/** 分享图请求的授权、版本边界和原生交付。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveUser } from "@/data/store";
import { setToken } from "@/services/api";
import { bindShareSession, exportShareCard, type ShareCardRequest } from "@/services/share-card";
import { shareJournalCardToTimeline } from "@/pages/share/share-timeline";
import { saveExportedImage } from "@/pages/share/save-to-album";
import { resetUniStorage } from "../setup";

const baseUni = uni;
const target: ShareCardRequest = { serverId: 2, revision: 3, layout: "strip" };
const download = vi.fn<(options: { url: string; header: Record<string, string>; success: (result: { statusCode: number; tempFilePath: string }) => void }) => void>();
const menu = vi.fn<(options: { path: string; success: () => void; fail: (error: unknown) => void }) => void>();
const album = vi.fn<(options: { filePath: string; success: () => void }) => void>();

/** 建立指定微信会话，两个测试账号保留同一 UID。 */
function login(openid: string) {
  saveUser({ userId: "17", openid });
  setToken("token-" + openid);
}

beforeEach(() => {
  resetUniStorage();
  vi.resetAllMocks();
  vi.stubGlobal("uni", { ...baseUni, downloadFile: download, saveImageToPhotosAlbum: album });
  vi.stubGlobal("wx", { showShareImageMenu: menu });
  login("A");
  download.mockImplementation(({ success }) => success({ statusCode: 200, tempFilePath: "wxfile://card.jpg" }));
  menu.mockImplementation(({ success }) => success());
  album.mockImplementation(({ success }) => success());
});
afterEach(() => vi.unstubAllGlobals());

describe("分享卡导出", () => {
  it.each([[500, "fail"], [409, "stale"], [404, "stale"]] as const)("下载失败 %s 时不调起菜单", async (statusCode, kind) => {
    download.mockImplementationOnce(({ success }) => success({ statusCode, tempFilePath: "" }));
    expect(await shareJournalCardToTimeline(target, bindShareSession())).toMatchObject({ kind });
    expect(menu).not.toHaveBeenCalled();
  });

  it("按指定版本认证下载，两种原生操作都只收到本地路径", async () => {
    expect(await shareJournalCardToTimeline(target, bindShareSession())).toEqual({ kind: "ok" });
    await exportShareCard(target, bindShareSession(), saveExportedImage);
    expect(download.mock.calls[0][0]).toMatchObject({
      url: expect.stringMatching(/\/api\/journal\/documents\/2\/share\?revision=3&layout=strip$/),
      header: { Authorization: "Bearer token-A" },
    });
    expect(menu).toHaveBeenCalledWith(expect.objectContaining({ path: "wxfile://card.jpg" }));
    expect(album).toHaveBeenCalledWith(expect.objectContaining({ filePath: "wxfile://card.jpg" }));
  });

  it("用户取消原生菜单", async () => {
    menu.mockImplementationOnce(({ fail }) => fail({ errMsg: "cancel" }));
    expect(await shareJournalCardToTimeline(target, bindShareSession())).toEqual({ kind: "cancel" });
  });

  it.each(["album", "timeline"] as const)("下载中切号阻止 %s 原生操作", async (action) => {
    download.mockImplementationOnce(({ success }) => {
      login("B");
      success({ statusCode: 200, tempFilePath: "wxfile://A.jpg" });
    });
    const session = bindShareSession();
    if (action === "album") await expect(exportShareCard(target, session, saveExportedImage)).rejects.toMatchObject({ code: "share_session_changed" });
    else expect(await shareJournalCardToTimeline(target, session)).toMatchObject({ kind: "fail" });
    expect(download.mock.calls[0][0].header).toEqual({ Authorization: "Bearer token-A" });
    expect(album).not.toHaveBeenCalled();
    expect(menu).not.toHaveBeenCalled();
  });
});
