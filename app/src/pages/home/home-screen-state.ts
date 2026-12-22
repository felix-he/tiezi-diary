/** 首页的示例、加载与失败状态展示。 */
import type { HomeScreenView } from "./home-view";
import { buildHomeViewModel } from "./home-view";
import {
  normalizeScreenQueryState,
  screenQueryOverridesBaseline,
  type ScreenQueryState,
} from "@/pages/screen-query-state";

export {
  normalizeScreenQueryState as normalizeHomeScreenState,
  screenQueryOverridesBaseline,
  type ScreenQueryState,
};

export const HOME_LOADING_HINT = "正在翻开今天这一页…";
export const HOME_ERROR_COPY = "今天这一页暂时没翻开。";
export const HOME_ERROR_RETRY = "重新打开";

export interface HomeFixtureFlags {
  readonly fixtureState: ScreenQueryState | null;
  /** LOADING 不展示连续训练卡（仅保留最近一篇 skeleton） */
  readonly hideStreakCard: boolean;
  readonly showRecentSkeleton: boolean;
  /** 失败态不展示 baseline 最近一篇真卡（screens.md LOADING 同区互斥） */
  readonly hideRecentCard: boolean;
  readonly stateHint: string | null;
  readonly stateAction: string | null;
  readonly primaryDisabled: boolean;
}

const EMPTY_FLAGS: HomeFixtureFlags = {
  fixtureState: "empty",
  hideStreakCard: false,
  showRecentSkeleton: false,
  hideRecentCard: false,
  stateHint: null,
  stateAction: null,
  primaryDisabled: false,
};

/** 状态决定首页可用控件与加载占位。 */
export function homeFixtureFlags(
  state: ScreenQueryState | null,
): HomeFixtureFlags {
  if (!state) {
    return {
      fixtureState: null,
      hideStreakCard: false,
      showRecentSkeleton: false,
      hideRecentCard: false,
      stateHint: null,
      stateAction: null,
      primaryDisabled: false,
    };
  }
  if (state === "empty") return EMPTY_FLAGS;
  if (state === "loading") {
    return {
      fixtureState: "loading",
      hideStreakCard: true,
      showRecentSkeleton: true,
      hideRecentCard: false,
      stateHint: HOME_LOADING_HINT,
      stateAction: null,
      primaryDisabled: true,
    };
  }
  return {
    fixtureState: "error",
    hideStreakCard: false,
    showRecentSkeleton: false,
    hideRecentCard: true,
    stateHint: HOME_ERROR_COPY,
    stateAction: HOME_ERROR_RETRY,
    primaryDisabled: false,
  };
}

/** 显式空态使用空列表，示例状态保留设计稿的外壳。 */
export function buildHomeViewForScreenState(input: {
  state: ScreenQueryState | null;
  baseline: boolean;
  entries: Parameters<typeof buildHomeViewModel>[0]["entries"];
  now?: Date;
}): { view: HomeScreenView; flags: HomeFixtureFlags } {
  const flags = homeFixtureFlags(input.state);
  return {
    flags,
    view: buildHomeViewModel({
      baseline: input.baseline && input.state === null,
      entries: input.state ? [] : input.entries,
      now: input.now,
    }),
  };
}
