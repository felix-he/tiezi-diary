import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { E14_DIARY_DRAFT, E14_DIARY_VM } from "@/fixtures";

const pageSource = readFileSync(
  new URL("../../src/pages/diary/index.vue", import.meta.url),
  "utf8",
);
const photoStackSource = readFileSync(
  new URL(
    "../../src/components/diary-baseline/DiaryPhotoStack.vue",
    import.meta.url,
  ),
  "utf8",
);
const metaHeaderSource = readFileSync(
  new URL(
    "../../src/components/diary-baseline/DiaryMetaHeader.vue",
    import.meta.url,
  ),
  "utf8",
);
const photoPrintSource = readFileSync(
  new URL(
    "../../src/components/design-system/PhotoPrint.vue",
    import.meta.url,
  ),
  "utf8",
);
const pagesConfig = JSON.parse(
  readFileSync(new URL("../../src/pages.json", import.meta.url), "utf8"),
) as {
  pages: Array<{ path: string; style?: { navigationStyle?: string } }>;
};

describe("diary baseline USER-UI-01 state", () => {
  it("shows the frozen e14 sample only through an explicit development fixture", () => {
    expect(pageSource).toContain('import.meta.env.DEV && query.baseline === "1"');
    expect(pageSource).not.toContain('query.mode');
    expect(E14_DIARY_DRAFT.bodyParagraphs).toEqual(
      E14_DIARY_VM.visibleParagraphs,
    );
    expect(E14_DIARY_VM.entry.dateCN).toBe("十一月十三日");
    expect(E14_DIARY_VM.entry.weightKg).toBe(60);
    expect(E14_DIARY_VM.entry.setScheme).toBe("5 组 × 5 次");
    expect(E14_DIARY_VM.entry.volumeKg).toBe(4120);
    expect(E14_DIARY_VM.entry.durationMinutes).toBe(52);
  });

  it("offers sharing and same-day chat from the read-only page", () => {
    expect(metaHeaderSource).not.toContain("改一个词");
    expect(pageSource).not.toMatch(/保存这一页|就这版|放弃改动|switchMode/);
    expect(pageSource).toContain("生成分享卡");
    expect(pageSource).toContain("回聊天补充");
    expect(pageSource).toContain("uni.navigateTo");
  });

  it("uses page-local navigation for diary and timeline baseline screens", () => {
    const styleByPath = new Map(
      pagesConfig.pages.map((page) => [page.path, page.style]),
    );

    expect(styleByPath.get("pages/diary/index")?.navigationStyle).toBe("custom");
    expect(styleByPath.get("pages/timeline/index")?.navigationStyle).toBe(
      "custom",
    );
    expect(metaHeaderSource).toContain('v-if="sequenceNumber > 0"');
  });

  it("shows the date once under the title and goes straight from prose to photos", () => {
    expect(metaHeaderSource).not.toMatch(/VerticalDate|dateCN/);
    expect(metaHeaderSource.match(/{{ dateDisplay }}/g)).toHaveLength(1);
    expect(metaHeaderSource.indexOf("{{ title }}")).toBeLessThan(metaHeaderSource.indexOf("{{ dateDisplay }}"));
    expect(pageSource).not.toMatch(/diary-exercise|sheetFromTrainingEntry|动作待补|重量待补|组次待补/);
    expect(pageSource).toMatch(/{{ paragraph }}\s*<\/text>\s*<DiaryPhotoStack\b/);
  });

  it("uses native proportional sizing for diary photos and fill for fixed frames", () => {
    expect(photoStackSource).toContain("<PhotoPrint");
    expect(photoStackSource).toContain(":src=\"photo.previewUrl\"");
    expect(photoStackSource).toContain('width="100%"');
    expect(photoStackSource).toContain('height="auto"');
    expect(photoPrintSource).toContain('props.height === "auto"');
    expect(photoPrintSource).toContain("autoHeight ? 'widthFix' : 'aspectFill'");
  });
});
