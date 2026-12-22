import {
  normalizeScreenQueryState,
  screenQueryOverridesBaseline,
  type ScreenQueryState,
} from "@/pages/screen-query-state";

export {
  normalizeScreenQueryState as normalizeShareScreenState,
  screenQueryOverridesBaseline,
  type ScreenQueryState,
};

export const SHARE_EMPTY_COPY = "这一页还差一张照片或一句话。";
export const SHARE_EMPTY_ACTION = "回日记补上";
export const SHARE_LOADING_SAVE = "正在画这张卡…";
export const SHARE_LOADING_SHARE = "正在准备分享…";
export const SHARE_ERROR_COPY = "这张卡没画好。";
export const SHARE_ERROR_RETRY = "再画一次";

export interface ShareScreenFixtureFlags {
  readonly fixtureState: ScreenQueryState | null;
  readonly showCardSkeleton: boolean;
  readonly blockExport: boolean;
  readonly bannerCopy: string | null;
  readonly bannerAction: string | null;
  readonly saveLabel: string;
  readonly shareLabel: string;
}

export function shareScreenFixtureFlags(
  state: ScreenQueryState | null,
): ShareScreenFixtureFlags {
  if (!state) {
    return {
      fixtureState: null,
      showCardSkeleton: false,
      blockExport: false,
      bannerCopy: null,
      bannerAction: null,
      saveLabel: "保存图片",
      shareLabel: "分享到朋友圈",
    };
  }
  if (state === "empty") {
    return {
      fixtureState: "empty",
      showCardSkeleton: false,
      blockExport: true,
      bannerCopy: SHARE_EMPTY_COPY,
      bannerAction: SHARE_EMPTY_ACTION,
      saveLabel: "保存图片",
      shareLabel: "分享到朋友圈",
    };
  }
  if (state === "loading") {
    return {
      fixtureState: "loading",
      showCardSkeleton: true,
      blockExport: true,
      bannerCopy: null,
      bannerAction: null,
      saveLabel: SHARE_LOADING_SAVE,
      shareLabel: SHARE_LOADING_SHARE,
    };
  }
  return {
    fixtureState: "error",
    showCardSkeleton: false,
    blockExport: false,
    bannerCopy: SHARE_ERROR_COPY,
    bannerAction: SHARE_ERROR_RETRY,
    saveLabel: "保存图片",
    shareLabel: "分享到朋友圈",
  };
}

/** 空态不导出卡；加载态只骨架；失败态可保留已生成卡（screens.md 分享）。 */
export function shouldShowShareCard(
  flags: Pick<
    ShareScreenFixtureFlags,
    "fixtureState" | "showCardSkeleton"
  >,
): boolean {
  if (flags.fixtureState === "empty") return false;
  if (flags.showCardSkeleton) return false;
  return true;
}