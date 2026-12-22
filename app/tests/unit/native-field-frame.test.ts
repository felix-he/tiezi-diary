/** 验证正式日记与草稿输入分离。 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = resolve(process.cwd(), "..");
const read = (path: string) => readFileSync(resolve(projectRoot, path), "utf8");

const diaryIndexSource = read("app/src/pages/diary/index.vue");

describe("native input frame on view wrapper", () => {
  it("leaves the diary reader free of draft inputs", () => {
    expect(diaryIndexSource).not.toMatch(/textarea|diary-editor|saveEdit/);
    expect(diaryIndexSource).toContain('<TalkMarkdown :text="text.body"');
  });
});
