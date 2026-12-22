/**
 * 分享页「保存到相册」的失败分流。
 *
 * 微信首次调用 saveImageToPhotosAlbum 会自己弹授权框；只有用户拒绝后再次调用
 * 才会拿到权限拒绝错误。此时不能只弹 toast，必须给出「去设置」出路。
 * 其他失败（非权限原因）保持原来只有 toast 的行为。
 */
import { isAlbumPermissionDenied } from "@/services/media";

export type SaveToAlbumFailure =
  | { kind: "permission-denied" }
  | { kind: "error"; message: string };

export type SaveToAlbumDeps = {
  /** 判定是否权限被拒；默认用 media 服务的相册权限判定。 */
  isDenied?: (err: unknown) => boolean;
  showToast?: (opts: { title: string; icon: "none" }) => void;
  showModal?: (opts: {
    title: string;
    content: string;
    confirmText: string;
    cancelText: string;
    success?: (res: { confirm: boolean; cancel: boolean }) => void;
  }) => void;
  openSetting?: (opts: {
    success?: (res: { authSetting?: Record<string, boolean> }) => void;
    fail?: () => void;
  }) => void;
};

export const ALBUM_PERMISSION_DENIED_TITLE = "没有相册权限";
export const ALBUM_PERMISSION_DENIED_CONTENT =
  "保存到相册需要你授权「添加到照片」权限，去设置里打开就能继续保存。";
export const ALBUM_PERMISSION_CONFIRM_TEXT = "去设置";
export const ALBUM_PERMISSION_CANCEL_TEXT = "算了";

/** 把原始错误归类：权限被拒 vs 普通失败。 */
export function classifySaveToAlbumError(
  error: unknown,
  deps: Pick<SaveToAlbumDeps, "isDenied"> = {},
): SaveToAlbumFailure {
  const isDenied = deps.isDenied ?? isAlbumPermissionDenied;
  if (isDenied(error)) return { kind: "permission-denied" };
  const msg = error instanceof Error && error.message ? error.message : "没存进相册";
  return { kind: "error", message: msg.length > 20 ? "没存进相册" : msg };
}

/**
 * 处理保存相册失败：权限被拒 → 弹「去设置」弹窗；其他失败 → 原来的 toast。
 * 返回是否走了「去设置」分支，便于调用方与测试断言。
 */
export function handleSaveToAlbumFailure(
  error: unknown,
  deps: SaveToAlbumDeps = {},
): SaveToAlbumFailure {
  const showToast = deps.showToast ?? ((opts) => uni.showToast(opts));
  const showModal = deps.showModal ?? ((opts) => uni.showModal(opts));
  const openSetting = deps.openSetting ?? ((opts) => uni.openSetting(opts));
  const failure = classifySaveToAlbumError(error, deps);

  if (failure.kind === "error") {
    showToast({ title: failure.message, icon: "none" });
    return failure;
  }

  showModal({
    title: ALBUM_PERMISSION_DENIED_TITLE,
    content: ALBUM_PERMISSION_DENIED_CONTENT,
    confirmText: ALBUM_PERMISSION_CONFIRM_TEXT,
    cancelText: ALBUM_PERMISSION_CANCEL_TEXT,
    success: (res) => {
      if (!res?.confirm) return;
      openSetting({
        success: () => {
          // 用户从设置页回来后可以重新点一次保存。
        },
        fail: () => {
          // 打开设置页失败：不再打扰用户，等待用户自行重试。
        },
      });
    },
  });
  return failure;
}

export function saveExportedImage(localPath: string): Promise<void> {
  // #ifdef H5
  if (typeof document !== "undefined") {
    const link = document.createElement("a");
    link.href = localPath;
    link.download = "铁子训练日记.jpg";
    document.body.append(link);
    link.click();
    link.remove();
    return Promise.resolve();
  }
  // #endif
  return new Promise((resolve, reject) => {
    uni.saveImageToPhotosAlbum({
      filePath: localPath,
      success: () => resolve(),
      fail: reject,
    });
  });
}
