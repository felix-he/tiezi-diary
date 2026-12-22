/** 冻结分享卡样例和真实导出入口的回归。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  E14_SHARE_CARD_FILE_VM,
  E14_SHARE_CARD_LETTER_VM,
} from "@/fixtures";
import {
  selectShareCardVM,
  shareCardSequenceLabel,
  shareCardVerticalDate,
  shareTemplateFromQuery,
} from "@/components/share-card-baseline/model";

const pageSource = readFileSync(
  new URL("../../src/pages/share/index.vue", import.meta.url),
  "utf8",
);
const cardSource = readFileSync(
  new URL(
    "../../src/components/share-card-baseline/ShareCardBaseline.vue",
    import.meta.url,
  ),
  "utf8",
);
const dumbbellSource = readFileSync(
  new URL(
    "../../src/components/share-card-baseline/ShareDumbbellMark.vue",
    import.meta.url,
  ),
  "utf8",
);
const iconSource = readFileSync(
  new URL(
    "../../src/components/share-card-baseline/dumbbell-mark.png",
    import.meta.url,
  ),
);
const photoStripSource = readFileSync(
  new URL(
    "../../src/components/share-card-baseline/SharePhotoStrip.vue",
    import.meta.url,
  ),
  "utf8",
);
const shareCardServiceSource = readFileSync(
  new URL("../../src/services/share-card.ts", import.meta.url),
  "utf8",
);
const shareTimelineSource = readFileSync(
  new URL("../../src/pages/share/share-timeline.ts", import.meta.url),
  "utf8",
);
const shareBridgeSource = readFileSync(
  new URL("../../src/services/share-bridge.ts", import.meta.url),
  "utf8",
);

describe("share-card-baseline USER-UI-01 contract", () => {
  it("applies card-stage spacing on a page view wrapper", () => {
    expect(pageSource).toMatch(
      /<view[^>]*\bcard-stage\b[^>]*>[\s\S]*share-card-skeleton/,
    );
    expect(pageSource).not.toMatch(/<ShareCardBaseline[^>]*\bcard-stage\b/);
  });

  it("fixes both screenshot states from the template query", () => {
    expect(shareTemplateFromQuery("letter")).toBe("letter");
    expect(shareTemplateFromQuery("file")).toBe("file");
    expect(shareTemplateFromQuery(undefined)).toBe("letter");
    expect(shareTemplateFromQuery("unknown")).toBe("letter");
    expect(selectShareCardVM("letter")).toBe(E14_SHARE_CARD_LETTER_VM);
    expect(selectShareCardVM("file")).toBe(E14_SHARE_CARD_FILE_VM);

    expect(pageSource).toContain("resolveRouteQueryFromLoad");
    expect(pageSource).toContain("query.template");
    expect(pageSource).toContain("query.entryId");
    expect(pageSource).toContain("selectShareCardVM(template.value)");
    expect(pageSource).toContain('label: "暖纸信笺"');
    expect(pageSource).toContain('label: "档案卡"');
    expect(pageSource).toContain('current="timeline"');
  });

  it("renders both templates from shared fixture facts", () => {
    const { template: _letterTemplate, ...letterFacts } =
      E14_SHARE_CARD_LETTER_VM;
    const { template: _fileTemplate, ...fileFacts } =
      E14_SHARE_CARD_FILE_VM;

    expect(letterFacts).toEqual(fileFacts);
    expect(E14_SHARE_CARD_LETTER_VM.mainPhoto).toBe(
      E14_SHARE_CARD_FILE_VM.mainPhoto,
    );
    expect(E14_SHARE_CARD_LETTER_VM.smallPhotos).toBe(
      E14_SHARE_CARD_FILE_VM.smallPhotos,
    );
    expect(E14_SHARE_CARD_LETTER_VM.quoteLines).toBe(
      E14_SHARE_CARD_FILE_VM.quoteLines,
    );
    expect(E14_SHARE_CARD_LETTER_VM.statsRows).toBe(
      E14_SHARE_CARD_FILE_VM.statsRows,
    );

    expect(cardSource).toContain(':src="model.mainPhoto.previewUrl"');
    expect(cardSource).toContain('v-for="row in model.statsRows"');
    expect(cardSource).toContain("model.quoteLines");
    expect(photoStripSource).toContain(':src="photo.previewUrl"');
    expect(cardSource).not.toContain("data:image");
    expect(cardSource).not.toContain("placeholder");
  });

  it("does not hard-code a trailing full stop inside the quote marks", () => {
    // 引语正文自带标点；模板只负责「」，不再补句号。
    expect(cardSource).toContain('「{{ quoteLines[0] }}{{ quoteLines[1] ? "" : "」" }}');
    expect(cardSource).toContain('class="quote-line">{{ quoteLines[1] }}」</text>');
    expect(cardSource).not.toContain("{{ quoteLines[1] }}。」");
    expect(cardSource).toContain('class="file-quote">「{{ model.quote }}」</text>');
    expect(cardSource).not.toContain('<text class="file-quote">「{{ model.quote }}。」</text>');
  });

  it("keeps source display derivations tied to the same entry", () => {
    expect(pageSource).toContain(":src=\"preview.path\"");
    expect(shareCardVerticalDate(E14_SHARE_CARD_LETTER_VM)).toBe(
      "十一月十三日 · 周四",
    );
    expect(shareCardSequenceLabel(E14_SHARE_CARD_FILE_VM)).toBe("第 14 练");
  });

  it("keeps export/share affordances on the real album save and image-menu share", () => {
    // data-baseline-mock 只作截图基线的定位锚点，行为已接真实实现。
    expect(pageSource).toContain('data-baseline-mock="save-image"');
    expect(pageSource).toContain('data-baseline-mock="share-timeline"');

    // 保存：服务端出图 + 真实相册保存。
    expect(pageSource).toContain("await exportShareCard(selected, session, saveExportedImage)");
    expect(readFileSync(new URL("../../src/pages/share/save-to-album.ts", import.meta.url), "utf8")).toContain("uni.saveImageToPhotosAlbum({");

    // 分享：出图后调微信图片面板。
    expect(pageSource).toContain(
      'import { shareJournalCardToTimeline } from "@/pages/share/share-timeline";',
    );
    expect(pageSource).toContain("await shareJournalCardToTimeline(selected, session)");

    // 不再是本地 mock：mock runner 已移除。
    expect(pageSource).not.toContain("runMockAction");

    // 不退回旧的原生分享按钮路径（真实路径走 showShareImageMenu）。
    expect(pageSource).not.toContain("open-type=\"share\"");
    expect(pageSource).not.toContain("onShareTimeline");
    expect(pageSource).not.toContain("onShareAppMessage");

    // 真实实现的落点：服务端渲染 JPEG 下载到本地，再交给相册与图片菜单。
    expect(shareCardServiceSource).toContain("/share?revision=");
    expect(shareCardServiceSource).toContain("downloadJournalFile(");
    expect(shareTimelineSource).toContain("shareExportedImage");
    expect(shareBridgeSource).toContain("showShareImageMenu");
  });

  it("uses source design tokens and no fabricated image assets", () => {
    expect(cardSource).toContain('@use "../../styles/tokens.scss" as *;');
    expect(cardSource).toContain("@include ds-font-serif;");
    expect(cardSource).toContain("rgba($color-ink, 0.75)");
    expect(pageSource).toContain('@use "../../styles/design-system.scss" as *;');
    expect(pageSource).not.toMatch(/data:image\/(?:jpeg|png|gif);base64/);
    expect(pageSource).not.toContain("<svg");
    expect(cardSource).not.toContain("<svg");
    expect(dumbbellSource).not.toContain("<svg");
    expect(photoStripSource).not.toContain("linear-gradient");
    expect(photoStripSource).not.toContain("background:");
    expect(iconSource.subarray(1, 4).toString("ascii")).toBe("PNG");
  });
});
