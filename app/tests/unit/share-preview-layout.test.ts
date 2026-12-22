import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const sharePageSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../src/pages/share/index.vue"),
  "utf8",
);
const journalShareSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../server/src/journal-share.ts"),
  "utf8",
);

describe("share preview layout", () => {
  it("撑开预览高度并按比例写入 style", () => {
    expect(sharePageSource).toContain("onPreviewImageLoad");
    expect(sharePageSource).toContain("670 * previewAspect.value");
    expect(sharePageSource).not.toContain("margin-top: auto");
    expect(sharePageSource).not.toMatch(/\.share-content\s*\{[^}]*display:\s*flex/s);
  });

  it("暖纸与档案卡照片均按原比例进分享图", () => {
    expect(journalShareSource).toContain("photos-hero img{width:100%;height:auto");
    expect(journalShareSource).toContain("photos-strip img{width:0;flex:1;min-width:0;height:auto");
    expect(journalShareSource).not.toContain("object-fit:cover");
    expect(journalShareSource).not.toContain("photos.hero img{height:280px");
  });
});