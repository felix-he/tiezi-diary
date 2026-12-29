import { afterEach, describe, expect, it, vi } from "vitest";
import { compressForVision, persistLocal } from "@/services/media";

afterEach(() => vi.unstubAllGlobals());

function offscreenCanvasStub() {
  const drawImage = vi.fn();
  const onloadRef: { fn: (() => void) | null } = { fn: null };
  const createOffscreenCanvas = vi.fn(() => ({
    getContext: () => ({ drawImage }),
    createImage: () => ({
      get onload() {
        return onloadRef.fn;
      },
      set onload(v: (() => void) | null) {
        onloadRef.fn = v;
      },
      onerror: null,
      src: "",
    }),
    toDataURL: vi.fn(() => "data:image/jpeg;base64,QUJD"),
  }));
  return { createOffscreenCanvas, onloadRef, drawImage };
}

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

  it("大图 compressImage 复查已缩边则不创建离屏 canvas", async () => {
    const shrunk = "wxfile://tmp/shrunk.jpg";
    const compressImage = vi.fn(({ success }) => success({ tempFilePath: shrunk }));
    const createOffscreenCanvas = vi.fn();
    const getImageInfo = vi
      .fn()
      .mockImplementationOnce(({ success }: { success: (r: object) => void }) =>
        success({ width: 2000, height: 1500 }),
      )
      .mockImplementationOnce(({ success }: { success: (r: object) => void }) =>
        success({ width: 1280, height: 960 }),
      )
      .mockImplementation(({ success }: { success: (r: object) => void }) =>
        success({ width: 1280, height: 960 }),
      );
    const getFileInfo = vi.fn(({ success }: { success: (r: object) => void }) => success({ size: 100 * 1024 }));
    vi.stubGlobal("uni", {
      compressImage,
      createOffscreenCanvas,
      getImageInfo,
      getFileSystemManager: () => ({ getFileInfo }),
    });
    await expect(compressForVision(tempFilePath)).resolves.toBe(shrunk);
    expect(compressImage).toHaveBeenCalledWith(
      expect.objectContaining({
        src: tempFilePath,
        compressedWidth: 1280,
        compressedHeight: 960,
        quality: 80,
      }),
    );
    expect(createOffscreenCanvas).not.toHaveBeenCalled();
  });

  it("大图 compressImage 复查仍超限时走 canvas 的 toDataURL 与 writeFile", async () => {
    const writeFile = vi.fn(({ success }) => success(undefined));
    const canvasToTempFilePath = vi.fn();
    const toDataURL = vi.fn(() => "data:image/jpeg;base64,QUJD");
    const { createOffscreenCanvas, onloadRef } = offscreenCanvasStub();
    createOffscreenCanvas.mockImplementation(() => ({
      getContext: () => ({ drawImage: vi.fn() }),
      createImage: () => ({
        get onload() {
          return onloadRef.fn;
        },
        set onload(v: (() => void) | null) {
          onloadRef.fn = v;
        },
        onerror: null,
        src: "",
      }),
      toDataURL,
    }));
    const compressImage = vi.fn(({ success }) => success({ tempFilePath: "wxfile://tmp/ignored.jpg" }));
    const getImageInfo = vi
      .fn()
      .mockImplementationOnce(({ success }: { success: (r: object) => void }) =>
        success({ width: 2000, height: 1500 }),
      )
      .mockImplementationOnce(({ success }: { success: (r: object) => void }) =>
        success({ width: 2000, height: 1500 }),
      )
      .mockImplementation(({ success }: { success: (r: object) => void }) =>
        success({ width: 1280, height: 960 }),
      );
    const getFileInfo = vi.fn(({ success }: { success: (r: object) => void }) => success({ size: 100 * 1024 }));
    vi.stubGlobal("uni", {
      compressImage,
      createOffscreenCanvas,
      getImageInfo,
      getFileSystemManager: () => ({ getFileInfo, writeFile }),
      canvasToTempFilePath,
    });
    vi.stubGlobal("wx", { env: { USER_DATA_PATH: "wxfile://usr" } });
    const promise = compressForVision(tempFilePath);
    await vi.waitFor(() => expect(onloadRef.fn).toBeTruthy());
    onloadRef.fn?.();
    await expect(promise).resolves.toMatch(/^wxfile:\/\/usr\/vision_.*\.jpg$/);
    expect(compressImage).toHaveBeenCalled();
    expect(createOffscreenCanvas).toHaveBeenCalled();
    expect(toDataURL).toHaveBeenCalledWith("image/jpeg", 0.55);
    expect(writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ encoding: "base64", data: "QUJD" }),
    );
    expect(canvasToTempFilePath).not.toHaveBeenCalled();
  });

  it("大图 compressImage 失败且没有画布时拒绝，不得返回原图", async () => {
    vi.stubGlobal("uni", {
      compressImage: vi.fn(({ fail }: { fail: (e: { errMsg: string }) => void }) =>
        fail({ errMsg: "compressImage fail" }),
      ),
      getImageInfo: vi.fn(({ success }) => success({ width: 1281, height: 800 })),
    });
    await expect(compressForVision(tempFilePath)).rejects.toThrow("offscreen canvas unavailable");
  });

  it("大图 compressImage 忽略尺寸且没有画布时拒绝", async () => {
    vi.stubGlobal("uni", {
      compressImage: vi.fn(({ success }) => success({ tempFilePath: "wxfile://tmp/still-big.jpg" })),
      getImageInfo: vi.fn(({ success }) => success({ width: 1281, height: 800 })),
    });
    await expect(compressForVision(tempFilePath)).rejects.toThrow("offscreen canvas unavailable");
  });

  it("writeFile 失败时拒绝大图处理", async () => {
    const { createOffscreenCanvas, onloadRef } = offscreenCanvasStub();
    vi.stubGlobal("uni", {
      compressImage: vi.fn(({ fail }: { fail: (e: { errMsg: string }) => void }) =>
        fail({ errMsg: "compressImage fail" }),
      ),
      createOffscreenCanvas,
      getImageInfo: vi.fn(({ success }) => success({ width: 1281, height: 800 })),
      getFileSystemManager: () => ({
        writeFile: ({ fail }: { fail: (e: { errMsg: string }) => void }) => fail({ errMsg: "writeFile fail" }),
      }),
    });
    vi.stubGlobal("wx", { env: { USER_DATA_PATH: "wxfile://usr" } });
    const promise = compressForVision(tempFilePath);
    await vi.waitFor(() => expect(onloadRef.fn).toBeTruthy());
    onloadRef.fn?.();
    await expect(promise).rejects.toThrow("writeFile fail");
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
    const volumeCall = compressImage.mock.calls.find(
      (args) => (args[0] as { quality?: number }).quality === 40,
    )?.[0] as { compressedWidth?: number } | undefined;
    expect(volumeCall).toEqual(expect.objectContaining({ src: tempFilePath, quality: 40 }));
    expect(volumeCall?.compressedWidth).toBeUndefined();
  });
});
