/** 核对公开阅读页与聊天页的顶部导航布局。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** 统一换行以比较模板和样式结构。 */
function readPage(path: string): string {
  return readFileSync(new URL(`../../src/pages/${path}`, import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
}

const home = readPage("home/index.vue");
const talk = readPage("diary/talk.vue");
const diary = readPage("diary/index.vue");
const timeline = readPage("timeline/index.vue");
const share = readPage("share/index.vue");
const progress = readPage("progress/index.vue");

describe("screen header layout", () => {
  it("uses the same 44rpx header band on every canonical page and platform", () => {
    const headerRows = [
      [home, "caption-row"],
      [talk, "caption-row"],
      [diary, "diary-caption-row"],
      [timeline, "caption-row"],
      [share, "caption-row"],
      [progress, "caption-row"],
    ] as const;

    for (const [source, rowClass] of headerRows) {
      expect(source).not.toMatch(/#\s*(?:ifdef|ifndef|endif)\s+MP-WEIXIN/);
      expect(source).not.toContain("mp-page-caption");
      expect(source.match(new RegExp(`class="${rowClass}"`, "g"))).toHaveLength(1);
      const rowStyles = source.match(
        new RegExp(`\\.${rowClass}\\s*\\{([^}]*)\\}`),
      )?.[1];
      expect(rowStyles).toMatch(/min-height:\s*44rpx/);
      expect(source).toContain(':style="pageSafeAreaStyle"');
    }

    for (const source of [home, talk, diary, timeline, share, progress]) {
      expect(source).toContain(":style=\"pageSafeAreaStyle\" />");
    }

    expect(share.match(/\.back-hit\s*\{([^}]*)\}/)?.[1]).toMatch(
        /margin:\s*-22rpx 0 -22rpx -12rpx/,
    );
    expect(diary.match(/\.diary-caption-link\s*\{([^}]*)\}/)?.[1]).toMatch(
      /min-height:\s*88rpx/,
    );
    expect(diary.match(/\.diary-caption-link\s*\{([^}]*)\}/)?.[1]).toMatch(
      /margin:\s*-22rpx 0 -22rpx -12rpx/,
    );
  });

  it("keeps back actions and page identity together in one left-aligned row", () => {
    const returnActions = [
      [talk, '@click="backHome"', '<text class="caption">'],
      [share, '@click="onBack"', '<text class="page-caption">分享卡</text>'],
    ] as const;

    for (const [source, action, identity] of returnActions) {
      expect(source).toContain(action);
      const actionIndex = source.indexOf(action);
      const identityIndex = source.indexOf(identity);
      expect(actionIndex).toBeGreaterThan(source.indexOf('class="caption-row"') - 1);
      expect(identityIndex).toBeGreaterThan(actionIndex);
      expect(source).not.toContain("capsule-clearance-right");
    }
  });

  it("shows just the return action above the diary title", () => {
    const row = diary.match(/<view class="diary-caption-row">([\s\S]*?)<template v-if="fixture">/)?.[1];
    expect(row).toContain('@click="backToSource"');
    expect(row).toContain("{{ captionBackLabel }}");
    expect(row).not.toContain("dateDisplay");
    expect(diary).not.toContain("capsule-clearance-right");
  });

  it("applies the approved header simplification to all first-level pages", () => {
    expect(home).not.toContain("caption-date");
    expect(home).toContain('<text class="date-title">{{ home.dateCN }}</text>');

    expect(timeline).toContain('<text class="caption">TIEZI JOURNAL</text>');
    expect(timeline).not.toContain("TIEZI JOURNAL · 我的训练册");
    expect(timeline).toContain(
      '<view class="archive-hint-row">\n        <text class="caption-right">按月翻回去</text>',
    );
    expect(progress).toContain(
      '<view class="progress-caption-note">\n        <text class="caption-right">{{ progress.captionRight }}</text>',
    );
  });
});
