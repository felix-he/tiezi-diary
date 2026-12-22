import { afterEach, describe, expect, it, vi } from "vitest";
import { shareExportedImage } from "@/services/share-bridge";

afterEach(() => vi.unstubAllGlobals());

describe("微信图片分享菜单", () => {
  const filePath = "wxfile://tmp.png";

  it("没有菜单或路径为空时不发起分享", async () => {
    expect(await shareExportedImage(filePath)).toBe("unsupported");
    const menu = vi.fn();
    vi.stubGlobal("wx", { showShareImageMenu: menu });
    expect(await shareExportedImage("")).toBe("unsupported");
    expect(menu).not.toHaveBeenCalled();
  });

  it("用导出的本地文件打开菜单", async () => {
    const menu = vi.fn(({ success }) => success());
    vi.stubGlobal("wx", { showShareImageMenu: menu });
    expect(await shareExportedImage(filePath)).toBe("ok");
    expect(menu).toHaveBeenCalledWith(expect.objectContaining({ path: filePath, filePath }));
  });

  it.each([
    [{ errMsg: "showShareImageMenu:fail cancel" }, "cancel"],
    [new Error("用户取消"), "cancel"],
    [{ errMsg: "showShareImageMenu:fail" }, "fail"],
  ])("区分用户取消和菜单调用失败", async (error, expected) => {
    vi.stubGlobal("wx", { showShareImageMenu: vi.fn(({ fail }) => fail(error)) });
    expect(await shareExportedImage(filePath)).toBe(expected);
  });
});
