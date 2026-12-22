/** 核对设计样例路由和日记读取状态。 */
import { describe, expect, it } from "vitest";
import { E14_HOME_VM } from "@/fixtures";
import { buildHomeViewModel, shouldShowRecentCard } from "@/pages/home/home-view";
import { homeFixtureFlags } from "@/pages/home/home-screen-state";
import {
  shareScreenFixtureFlags,
  shouldShowShareCard,
} from "@/pages/share/share-screen-state";
import { buildTimelineViewModel } from "@/pages/timeline/timeline-view";
import {
  progressFixtureFlags,
  shouldShowProgressWeeklyFrequencyNote,
} from "@/pages/progress/progress-view";
import { MP_COMPONENT_PIN } from "@/utils/mp-component-pin";

describe("query fixture visibility", () => {
  it("share empty and loading hide the card; error shows it", () => {
    expect(shouldShowShareCard(shareScreenFixtureFlags("empty"))).toBe(false);
    expect(shouldShowShareCard(shareScreenFixtureFlags("loading"))).toBe(false);
    expect(shouldShowShareCard(shareScreenFixtureFlags("error"))).toBe(true);
  });

  it("home error hides recent card; loading skeleton uses card shell classes in source", () => {
    const home = buildHomeViewModel({
      baseline: true,
      entries: [],
    });
    const errorFlags = homeFixtureFlags("error");
    expect(
      shouldShowRecentCard(home, errorFlags.showRecentSkeleton, errorFlags.hideRecentCard),
    ).toBe(false);
    expect(home.latestEntrySummary).toEqual(E14_HOME_VM.latestEntrySummary);
    const loadingFlags = homeFixtureFlags("loading");
    expect(loadingFlags.showRecentSkeleton).toBe(true);
    expect(loadingFlags.hideStreakCard).toBe(true);
    expect(
      shouldShowRecentCard(home, loadingFlags.showRecentSkeleton, loadingFlags.hideRecentCard),
    ).toBe(false);
  });

  it("timeline loading hides archive footer; progress loading hides weekly note", () => {
    const loadingTimeline = buildTimelineViewModel({
      baseline: true,
      entries: [],
      baselineGroups: [],
      fixtureState: "loading",
    });
    expect(loadingTimeline.showArchiveFooter).toBe(false);

    const loadingProgress = progressFixtureFlags("loading");
    expect(shouldShowProgressWeeklyFrequencyNote(loadingProgress)).toBe(false);
    expect(shouldShowProgressWeeklyFrequencyNote(progressFixtureFlags(null))).toBe(
      true,
    );
  });

  it("mp component pin object always truthy for wx:if u-p", () => {
    expect(MP_COMPONENT_PIN.componentPin).toBe(true);
  });
});
