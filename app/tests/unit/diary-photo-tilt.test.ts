import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { diaryPhotoDisplayRotateDeg } from "@/components/diary-baseline/diary-photo-tilt";

const photoStackSource = readFileSync(
  new URL(
    "../../src/components/diary-baseline/DiaryPhotoStack.vue",
    import.meta.url,
  ),
  "utf8",
);

describe("diary photo display tilt", () => {
  it("cycles design-reference angles by stack index", () => {
    expect(diaryPhotoDisplayRotateDeg(0)).toBe(-1);
    expect(diaryPhotoDisplayRotateDeg(1)).toBe(0.8);
    expect(diaryPhotoDisplayRotateDeg(2)).toBe(-0.6);
    expect(diaryPhotoDisplayRotateDeg(3)).toBe(-1);
    expect(diaryPhotoDisplayRotateDeg(4)).toBe(0.8);
  });

  it("does not use stored photo rotationDeg in DiaryPhotoStack", () => {
    expect(photoStackSource).toContain("diaryPhotoDisplayRotateDeg(index)");
    expect(photoStackSource).not.toContain(":rotate=\"photo.rotationDeg\"");
  });
});