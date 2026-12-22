/** 首页样例版式及正式日记入口的回归。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const homeSource = readFileSync(
  new URL("../../src/pages/home/index.vue", import.meta.url),
  "utf8",
);
const tabSource = readFileSync(
  new URL("../../src/components/app-tab-bar/app-tab-bar.vue", import.meta.url),
  "utf8",
);

describe("home shell USER-UI-01 contract", () => {
  it("defaults to the journal snapshot with optional baseline query", () => {
    expect(homeSource).toContain("buildHomeViewForScreenState");
    expect(homeSource).toContain("isBaselineQuery");
    expect(homeSource).toContain("listJournalDocuments");
    expect(homeSource).toContain("today-said");
    expect(homeSource).toContain('data-qa="home-talk-entry"');
    expect(homeSource).toContain("跟我聊一聊");
    expect(homeSource).toContain("今天练了什么");
    expect(homeSource).not.toContain("E14_HOME_VM");
    expect(homeSource).not.toContain("new Date");
    expect(homeSource).toContain("home.latestEntrySummary?.dateDisplay");
    expect(homeSource).not.toContain("latestEntry.dateDisplay");
    expect(homeSource).not.toContain("今天还空着");
    expect(homeSource).not.toContain("今天收好了");
    expect(homeSource).not.toContain("接着改");
    expect(homeSource).not.toContain("isTodayClosed");
  });

  it("keeps representative navigation functional", () => {
    expect(homeSource).not.toContain("/pages/capture/index?from=home");
    expect(homeSource).toContain("diaryRoute(entryId");
    expect(homeSource).toContain('talkRoute("home")');
    expect(tabSource).toContain("APP_ROUTES.home");
    expect(tabSource).toContain("APP_ROUTES.timeline");
    expect(tabSource).toContain("APP_ROUTES.progress");
  });

  it("keeps the three source tab labels", () => {
    expect(tabSource).toContain('label: "今天"');
    expect(tabSource).toContain('label: "训练册"');
    expect(tabSource).toContain('label: "我的"');
  });

  it("uses mark svg assets as backgrounds, not inline svg", () => {
    expect(homeSource).not.toMatch(/<svg[\s>]/i);
    expect(homeSource).not.toContain("today-said__mic-head");
    expect(homeSource).toContain("today-said__ico--mic");
    expect(homeSource).not.toContain("today-said__ico--shot");
    expect(homeSource).toContain("mic-accent.svg");
    expect(homeSource).not.toContain("shot-accent.svg");
    expect(homeSource).toContain("mic-ink.svg");
  });

  it("shimmers recent skeleton only while loading", () => {
    expect(homeSource).toContain("hideStreakCard");
    expect(homeSource).toContain('data-qa="home-recent-skeleton"');
    expect(homeSource).toContain("tiezi-shimmer");
    expect(homeSource).toContain("home-skeleton__shimmer");
    expect(homeSource).not.toContain("home-skeleton--streak");
  });
});