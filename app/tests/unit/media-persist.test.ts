import { afterEach, describe, expect, it, vi } from "vitest";
import { compressForVision, persistLocal } from "@/services/media";

afterEach(() => vi.unstubAllGlobals());

describe("聊天照片", () => {
  const tempFilePath = "wxfile://tmp/a.jpg";

  it("落盘成功后使用持久地址", async () => {
    const saveFile = vi.fn(({ success }) => success({ savedFilePath: "wxfile://saved/a.jpg" }));
    vi.stubGlobal("uni", { getFileSystemManager: () => ({ saveFile }) });
    await expect(persistLocal(tempFilePath)).resolves.toBe("wxfile://saved/a.jpg");
    expect(saveFile).toHaveBeenCalledWith(expect.objectContaining({ tempFilePath }));
  });

  it("落盘失败或没有文件系统时保留临时地址", async () => {
    vi.stubGlobal("uni", {});
    await expect(persistLocal(tempFilePath)).resolves.toBe(tempFilePath);
    vi.stubGlobal("uni", {
      getFileSystemManager: () => ({ saveFile: ({ fail }: { fail: () => void }) => fail() }),
    });
    await expect(persistLocal(tempFilePath)).resolves.toBe(tempFilePath);
  });

  it("没有画布时拒绝上传超过最长边限制的原图", async () => {
    vi.stubGlobal("uni", {
      getImageInfo: vi.fn(({ success }) => success({ width: 1281, height: 800 })),
    });
    await expect(compressForVision(tempFilePath)).rejects.toThrow("offscreen canvas unavailable");
  });

  it("已在尺寸范围内的大文件需继续压缩，压缩后超限则报错", async () => {
    const compressImage = vi.fn(({ success }) => success({ tempFilePath: "compressed.jpg" }));
    vi.stubGlobal("uni", {
      getImageInfo: vi.fn(({ success }) => success({ width: 1280, height: 800 })),
      getFileSystemManager: () => ({
        getFileInfo: vi.fn(({ success }) => success({ size: 801 * 1024 })),
      }),
      compressImage,
    });
    await expect(compressForVision(tempFilePath)).rejects.toThrow("still too large");
    expect(compressImage).toHaveBeenCalledWith(expect.objectContaining({ src: tempFilePath }));
  });
});
