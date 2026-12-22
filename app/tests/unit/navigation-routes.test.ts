import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  APP_ROUTES,
  appendRouteQuery,
  talkRoute,
  talkBackLabel,
  talkReturnRoute,
  diaryActiveTab,
  diaryBackLabel,
  diaryReturnRoute,
  normalizeTalkSource,
  normalizeDiarySource,
} from "@/utils/routes";

const readPage = (relativePath: string) =>
  readFileSync(new URL(`../../src/${relativePath}`, import.meta.url), "utf8");

const pagesConfig = JSON.parse(
  readFileSync(new URL("../../src/pages.json", import.meta.url), "utf8"),
) as { pages: Array<{ path: string }> };

describe("application navigation routes", () => {
  it("keeps one canonical surface for timeline, progress, and talk", () => {
    const paths = pagesConfig.pages.map((page) => page.path);
    expect(paths.sort()).toEqual([
      "pages/about/index", "pages/diary/index", "pages/diary/talk", "pages/feedback/index",
      "pages/home/index", "pages/legal/index", "pages/progress/index", "pages/share/index", "pages/timeline/index",
    ]);
  });

  it("uses canonical helpers and preserves Talk return context", () => {
    expect(talkRoute(normalizeTalkSource("timeline"))).toBe("/pages/diary/talk?from=timeline");
    expect(talkRoute(normalizeTalkSource("capture"))).toBe("/pages/diary/talk?from=unknown");
    expect(talkReturnRoute("home")).toBe(APP_ROUTES.home);
    expect(talkReturnRoute("timeline")).toBe(APP_ROUTES.timeline);
    expect(talkBackLabel("home")).toBe("‹ 今天");
    expect(talkBackLabel("timeline")).toBe("‹ 训练册");
    expect(normalizeTalkSource("home")).toBe("home");
    expect(normalizeTalkSource("capture")).toBe("unknown");
    expect(diaryActiveTab(normalizeDiarySource("home"))).toBe("home");
    expect(diaryActiveTab(normalizeDiarySource("timeline"))).toBe("timeline");
    expect(diaryActiveTab(normalizeDiarySource("share"))).toBe("timeline");
    expect(diaryReturnRoute("timeline")).toBe(APP_ROUTES.timeline);
    expect(diaryReturnRoute("share")).toBe(APP_ROUTES.timeline);
    expect(diaryReturnRoute("home")).toBe(APP_ROUTES.home);
    expect(diaryReturnRoute("unknown")).toBe(APP_ROUTES.home);
    expect(diaryBackLabel("timeline")).toBe("‹ 训练册");
    expect(diaryBackLabel("share")).toBe("‹ 训练册");
    expect(diaryBackLabel("home")).toBe("‹ 今天");
    expect(diaryBackLabel("unknown")).toBe("‹ 今天");
    expect(appendRouteQuery(APP_ROUTES.talk, { from: "timeline" })).toBe(
      "/pages/diary/talk?from=timeline",
    );
  });

  it("keeps Diary activity context in page markup", () => {
    const diarySource = readPage("pages/diary/index.vue");
    expect(diarySource).toContain('data-qa="page-diary"');
    expect(diarySource).toMatch(
      /<app-tab-bar\b[^>]*:current="activeTab"[^>]*\/>/,
    );
    expect(diarySource).toContain(
      'const activeTab = computed(() => diaryActiveTab(source.value))',
    );
    expect(diarySource).toContain('source.value = normalizeDiarySource(query.from)');
    expect(diarySource).toContain("diaryActiveTab(source.value)");
    expect(diarySource).toContain("diaryBackLabel(source.value)");
    expect(diarySource).toContain("diaryReturnRoute(source.value)");
    expect(diarySource).toContain("function backToSource(): void");
    expect(diarySource).not.toContain("ensureDiaryGenerated");
  });
});
