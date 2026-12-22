import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  timelineEntryTarget,
  timelineMark,
  timelineTodayStatus,
} from "@/components/timeline-baseline/model";
import {
  E14_TIMELINE_VM,
  TRAINING_ENTRY_SUMMARIES,
  photoAssetById,
} from "@/fixtures";

const timelineSource = readFileSync(
  new URL("../../src/pages/timeline/index.vue", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");
const rowSource = readFileSync(
  new URL(
    "../../src/components/timeline-baseline/TimelineEntryRow.vue",
    import.meta.url,
  ),
  "utf8",
);

describe("timeline baseline USER-UI-01 contract", () => {
  it("renders exactly two month groups and five canonical entries", () => {
    const entries = E14_TIMELINE_VM.groups.flatMap((group) => group.entries);

    expect(E14_TIMELINE_VM.groups.map((group) => group.monthLabel)).toEqual([
      "11月",
      "10月",
    ]);
    expect(E14_TIMELINE_VM.groups.map((group) => group.monthEn)).toEqual([
      "NOV",
      "OCT",
    ]);
    expect(entries.map((entry) => entry.id)).toEqual([
      "e14",
      "e13",
      "e1026",
      "e1019",
      "e1005",
    ]);
    expect(TRAINING_ENTRY_SUMMARIES).toHaveLength(5);

    for (const entry of entries) {
      const photo = photoAssetById(entry.photoId);
      expect(photo.thumbnailUrl).toBeTruthy();
      expect(photo.altText).toBeTruthy();
    }
  });

  it("uses baseline fixtures only through timeline view model", () => {
    expect(timelineSource).toContain('from "./timeline-view"');
    expect(timelineSource).toContain("buildTimelineViewModel");
    expect(timelineSource).toContain("E14_TIMELINE_VM");
    expect(timelineSource).not.toContain("todayStr");
    expect(timelineSource).not.toContain("new Date");
    expect(timelineSource).not.toContain("60 公斤");
    expect(timelineSource).not.toContain("5 组 × 5 次");
    expect(timelineSource).not.toContain("4,120 kg");
  });

  it("keeps diary, talk, and three-tab navigation functional", () => {
    expect(timelineSource).toContain('url: talkRoute("timeline")');
    expect(timelineSource).not.toContain("startTrainingDraft");
    expect(timelineSource).toContain('current="timeline"');
    expect(rowSource).toContain("timelineEntryTarget(props.id)");
    expect(timelineEntryTarget("e13")).toBe(
      "/pages/diary/index?entryId=e13&from=timeline",
    );
  });

  it("implements today, just-saved, date chip, and streak seal states", () => {
    expect(timelineTodayStatus("today")).toEqual({
      visible: true,
      label: "今天",
      filled: false,
    });
    expect(timelineTodayStatus("just_saved")).toEqual({
      visible: true,
      label: "刚写好 · 已收进册子",
      filled: true,
    });
    expect(timelineTodayStatus("past").visible).toBe(false);
    expect(timelineMark("连续第 3 练", "连续第 3 练", "past")).toEqual({
      kind: "seal",
      label: "连续第 3 练",
    });
    expect(timelineMark("", "10.26", "past")).toEqual({
      kind: "chip",
      label: "10.26",
    });
    expect(timelineMark("第 14 练", "今天", "today")).toBeNull();

    expect(timelineSource).toContain(":text=\"timelineView.streakSealText\"");
    expect(rowSource).toContain("照片暂缺");
  });

  it("shows dynamic footer copy and puts the creation CTA beside the archive hint", () => {
    expect(timelineSource).toContain("timelineView.footerCopy");
    expect(timelineSource.match(/记今天的训练/g)).toHaveLength(1);
    expect(timelineSource).toMatch(
      /<view class="archive-hint-row">\s*<text[^>]*>按月翻回去<\/text>\s*<button[^>]*>\s*记今天的训练\s*<\/button>\s*<\/view>/,
    );
    expect(timelineSource.indexOf("记今天的训练")).toBeLessThan(
      timelineSource.indexOf("<TimelineMonthGroup"),
    );
  });

  it("uses list display rotation instead of stored photo rotationDeg", () => {
    expect(timelineSource).toContain("timelinePhotoDisplayRotationDeg");
    expect(timelineSource).toContain("groupOffsets[groupIndex] + entryIndex");
    expect(timelineSource).not.toContain(":photo-rotation=\"entry.photo.rotationDeg\"");
  });

  it("empty mode keeps a short timeline band without flex-grow", () => {
    expect(timelineSource).toContain("timeline--empty");
    expect(timelineSource).toContain("timelineView.mode === 'empty'");
    expect(timelineSource).toMatch(/\.timeline--empty\s*\{[\s\S]*?flex:\s*0\s+0\s+auto/);
    expect(timelineSource).toContain("min-height: 360rpx");
    expect(timelineSource).toMatch(
      /\.timeline--empty\s+\.archive-note\s*\{[\s\S]*?margin-top:\s*auto/,
    );
    expect(timelineSource).not.toMatch(
      /\.timeline--empty\s*\{[\s\S]*?flex:\s*1\b/,
    );
  });
});
