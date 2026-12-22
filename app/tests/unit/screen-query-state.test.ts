/** 核对设计样例路由和日记读取状态。 */
import { describe, expect, it } from "vitest";
import {
  normalizeScreenQueryState,
  parseQueryFromFullPath,
  resolveRouteQueryFromShow,
  screenQueryOverridesBaseline,
  screenStateFromRouteQuery,
} from "@/pages/screen-query-state";
import {
  HOME_ERROR_COPY,
  HOME_LOADING_HINT,
  buildHomeViewForScreenState,
} from "@/pages/home/home-screen-state";
import { isBaselineQuery } from "@/pages/home/home-view";
import {
  TIMELINE_EMPTY_FOOTER,
  TIMELINE_ERROR_COPY,
  buildTimelineViewModel,
} from "@/pages/timeline/timeline-view";
import { E14_TIMELINE_VM } from "@/fixtures";
import {
  SHARE_EMPTY_COPY,
  shareScreenFixtureFlags,
} from "@/pages/share/share-screen-state";
import {
  PROGRESS_EMPTY_CHART_NOTE,
  PROGRESS_ERROR_COPY,
  buildProgressViewModel,
  progressFixtureFlags,
} from "@/pages/progress/progress-view";

describe("resolveRouteQueryFromShow", () => {
  it("reads state from fullPath when options still have baseline=1", () => {
    const query = resolveRouteQueryFromShow(() => [
      {
        options: { baseline: "1" },
        $page: { fullPath: "/pages/home/index?state=loading" },
      },
    ]);
    expect(query.state).toBe("loading");
    expect(screenStateFromRouteQuery(query)).toBe("loading");
    expect(query.baseline).toBeUndefined();
  });

  it("does not inject cold-start query", () => {
    const query = parseQueryFromFullPath("/pages/home/index?state=empty");
    expect(query.state).toBe("empty");
    expect(resolveRouteQueryFromShow(() => [
      {
        options: { baseline: "1" },
        $page: { fullPath: "/pages/home/index?baseline=1" },
      },
    ])).toEqual({ baseline: "1" });
  });

  it("ignores stale options when fullPath has no query string", () => {
    const query = resolveRouteQueryFromShow(() => [
      {
        options: { state: "loading" },
        $page: { fullPath: "/pages/home/index" },
      },
    ]);
    expect(query).toEqual({});
    expect(screenStateFromRouteQuery(query)).toBeNull();
  });
});

describe("normalizeScreenQueryState", () => {
  it("accepts only empty, loading, error", () => {
    expect(normalizeScreenQueryState("empty")).toBe("empty");
    expect(normalizeScreenQueryState("loading")).toBe("loading");
    expect(normalizeScreenQueryState("error")).toBe("error");
    expect(normalizeScreenQueryState("normal")).toBeNull();
    expect(normalizeScreenQueryState(undefined)).toBeNull();
  });
});

describe("screen fixture copy vs baseline", () => {
  it("state query overrides baseline for home loading hint", () => {
    expect(screenQueryOverridesBaseline("loading")).toBe(true);
    const { flags } = buildHomeViewForScreenState({
      state: "loading",
      baseline: true,
      entries: [],
    });
    expect(flags.stateHint).toBe(HOME_LOADING_HINT);
    expect(isBaselineQuery({ baseline: "1" })).toBe(true);
  });

  it("baseline without state still uses fixture VM", () => {
    const { view } = buildHomeViewForScreenState({
      state: null,
      baseline: true,
      entries: [{ id: "x" } as never],
    });
    expect(view.sequenceNumber).toBe(14);
  });

  it("home error frozen copy", () => {
    const { flags } = buildHomeViewForScreenState({
      state: "error",
      baseline: false,
      entries: [],
    });
    expect(flags.stateHint).toBe(HOME_ERROR_COPY);
  });

  it("timeline query empty vs baseline", () => {
    const emptyQuery = buildTimelineViewModel({
      baseline: true,
      entries: [],
      baselineGroups: E14_TIMELINE_VM.groups,
      fixtureState: "empty",
    });
    expect(emptyQuery.mode).toBe("empty");
    expect(emptyQuery.footerCopy).toBe(TIMELINE_EMPTY_FOOTER);

    const baseline = buildTimelineViewModel({
      baseline: true,
      entries: [],
      baselineGroups: E14_TIMELINE_VM.groups,
      fixtureState: null,
    });
    expect(baseline.mode).toBe("baseline");
    expect(baseline.groups.length).toBeGreaterThan(0);
  });

  it("timeline error copy", () => {
    const view = buildTimelineViewModel({
      baseline: false,
      entries: [],
      baselineGroups: [],
      fixtureState: "error",
    });
    expect(view.footerCopy).toBe(TIMELINE_ERROR_COPY);
    expect(view.stateAction).toBe("重新翻开");
  });

  it("share and progress frozen states", () => {
    expect(shareScreenFixtureFlags("empty").bannerCopy).toBe(SHARE_EMPTY_COPY);
    expect(progressFixtureFlags("error").stateBannerCopy).toBe(PROGRESS_ERROR_COPY);
    const emptyVm = buildProgressViewModel({
      baseline: true,
      entries: [],
      fixtureState: "empty",
    });
    expect(emptyVm.weeklyFrequencyLabel).toBe(PROGRESS_EMPTY_CHART_NOTE);
    expect(emptyVm.weekCount).toBe(0);
  });
});
