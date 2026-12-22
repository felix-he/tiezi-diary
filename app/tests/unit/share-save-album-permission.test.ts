import "../setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isAlbumPermissionDenied } from "@/services/media";
import {
  ALBUM_PERMISSION_CANCEL_TEXT,
  ALBUM_PERMISSION_CONFIRM_TEXT,
  classifySaveToAlbumError,
  handleSaveToAlbumFailure,
} from "@/pages/share/save-to-album";

/**
 * 局部扩展 uni stub：tests/setup.ts 里的 stub 不带 openSetting，
 * 且不能改 setup.ts（会影响所有其他测试）。
 */
type ModalOptions = {
  title: string;
  content: string;
  confirmText: string;
  cancelText: string;
  success?: (res: { confirm: boolean; cancel: boolean }) => void;
};

let showToast: ReturnType<typeof vi.fn>;
let showModal: ReturnType<typeof vi.fn>;
let openSetting: ReturnType<typeof vi.fn>;

beforeEach(() => {
  showToast = vi.fn();
  showModal = vi.fn();
  openSetting = vi.fn((opts: { success?: (res: unknown) => void }) => {
    opts.success?.({ authSetting: { "scope.writePhotosAlbum": true } });
  });
  const uniStub = uni as unknown as {
    showToast: unknown;
    showModal: unknown;
    openSetting: unknown;
  };
  uniStub.showToast = showToast;
  uniStub.showModal = showModal;
  uniStub.openSetting = openSetting;
});

/** 微信 uni.saveImageToPhotosAlbum 失败时回调的原始错误对象形状。 */
function albumFail(errMsg: string): { errMsg: string } {
  return { errMsg };
}

describe("isAlbumPermissionDenied", () => {
  it("识别微信保存相册的权限拒绝 errMsg", () => {
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail auth deny"))).toBe(true);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail authorize no response"))).toBe(true);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail authorize:fail auth deny"))).toBe(true);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail permission denied"))).toBe(true);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail user deny"))).toBe(true);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail scope.writePhotosAlbum not declared"))).toBe(true);
  });

  it("普通失败不算权限拒绝", () => {
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail system error"))).toBe(false);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail user cancel"))).toBe(false);
    expect(isAlbumPermissionDenied(albumFail("saveImageToPhotosAlbum:fail cancel"))).toBe(false);
    expect(isAlbumPermissionDenied(undefined)).toBe(false);
    expect(isAlbumPermissionDenied(new Error("网络异常"))).toBe(false);
  });

  it("识别保存服务包装过的权限错误", () => {
    expect(isAlbumPermissionDenied(new Error("saveImageToPhotosAlbum:fail auth deny"))).toBe(true);
    expect(isAlbumPermissionDenied(new Error("saveImageToPhotosAlbum:fail cancel"))).toBe(false);
  });
});

describe("classifySaveToAlbumError", () => {
  it("权限拒绝归到 permission-denied", () => {
    expect(classifySaveToAlbumError(albumFail("saveImageToPhotosAlbum:fail auth deny"))).toEqual({
      kind: "permission-denied",
    });
    expect(classifySaveToAlbumError(albumFail("saveImageToPhotosAlbum:fail user deny"))).toEqual({
      kind: "permission-denied",
    });
  });

  it("其他失败保留原 toast 文案规则", () => {
    // 原实现只读 error.message；uni 的原始错误对象没有 message，
    // 因此和改动前一样回落到「没存进相册」。
    expect(classifySaveToAlbumError(albumFail("save fail"))).toEqual({
      kind: "error",
      message: "没存进相册",
    });
    // Error 实例带 message 时沿用 message（≤20 字）。
    expect(classifySaveToAlbumError(new Error("没存进相册"))).toEqual({
      kind: "error",
      message: "没存进相册",
    });
    expect(classifySaveToAlbumError(new Error("磁盘满了"))).toEqual({
      kind: "error",
      message: "磁盘满了",
    });
    // 超过 20 字回落成「没存进相册」。
    expect(classifySaveToAlbumError(new Error("x".repeat(30)))).toEqual({
      kind: "error",
      message: "没存进相册",
    });
    expect(classifySaveToAlbumError(undefined)).toEqual({
      kind: "error",
      message: "没存进相册",
    });
  });
});

describe("handleSaveToAlbumFailure", () => {
  it("权限拒绝时弹带「去设置」的 modal，而不是直接 toast", () => {
    const failure = handleSaveToAlbumFailure(
      albumFail("saveImageToPhotosAlbum:fail auth deny"),
    );

    expect(failure).toEqual({ kind: "permission-denied" });
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();

    const opts = showModal.mock.calls[0][0] as ModalOptions;
    expect(opts.confirmText).toBe(ALBUM_PERMISSION_CONFIRM_TEXT);
    expect(opts.confirmText).toBe("去设置");
    expect(opts.cancelText).toBe(ALBUM_PERMISSION_CANCEL_TEXT);
    expect(opts.cancelText).toBe("算了");
    expect(opts.title.length).toBeGreaterThan(0);
    expect(opts.content.length).toBeGreaterThan(0);
  });

  it("确认「去设置」后调用 uni.openSetting", () => {
    handleSaveToAlbumFailure(albumFail("saveImageToPhotosAlbum:fail user deny"));

    const opts = showModal.mock.calls[0][0] as ModalOptions;
    expect(openSetting).not.toHaveBeenCalled();

    opts.success?.({ confirm: true, cancel: false });

    expect(openSetting).toHaveBeenCalledTimes(1);
  });

  it("取消时不打开设置页", () => {
    handleSaveToAlbumFailure(albumFail("saveImageToPhotosAlbum:fail auth deny"));

    const opts = showModal.mock.calls[0][0] as ModalOptions;
    opts.success?.({ confirm: false, cancel: true });

    expect(openSetting).not.toHaveBeenCalled();
  });

  it("普通失败仍是原来的 toast，不弹 modal", () => {
    const failure = handleSaveToAlbumFailure(new Error("磁盘满了"));

    expect(failure).toEqual({
      kind: "error",
      message: "磁盘满了",
    });
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({
      title: "磁盘满了",
      icon: "none",
    });
    expect(showModal).not.toHaveBeenCalled();
    expect(openSetting).not.toHaveBeenCalled();
  });

  it("普通失败的长 errMsg 也只 toast，且回落到「没存进相册」", () => {
    handleSaveToAlbumFailure(albumFail("saveImageToPhotosAlbum:fail system error"));

    expect(showToast).toHaveBeenCalledWith({ title: "没存进相册", icon: "none" });
    expect(showModal).not.toHaveBeenCalled();
    expect(openSetting).not.toHaveBeenCalled();
  });

  it("普通失败且错误信息超长时 toast 回落到「没存进相册」", () => {
    handleSaveToAlbumFailure(new Error("y".repeat(30)));

    expect(showToast).toHaveBeenCalledWith({ title: "没存进相册", icon: "none" });
    expect(showModal).not.toHaveBeenCalled();
  });

  it("支持注入依赖，便于测试与复用", () => {
    const injectedModal = vi.fn();
    const injectedOpenSetting = vi.fn();
    handleSaveToAlbumFailure(albumFail("saveImageToPhotosAlbum:fail auth deny"), {
      showModal: injectedModal,
      openSetting: injectedOpenSetting,
      showToast,
    });

    expect(injectedModal).toHaveBeenCalledTimes(1);
    expect(showModal).not.toHaveBeenCalled();

    const opts = injectedModal.mock.calls[0][0] as ModalOptions;
    opts.success?.({ confirm: true, cancel: false });
    expect(injectedOpenSetting).toHaveBeenCalledTimes(1);
  });
});
