import { describe, expect, it } from "vitest";
import { parseTalkInline, parseTalkMarkdown } from "@/pages/diary/talk-markdown";

describe("talk markdown", () => {
  it("renders bold words and leaves the surrounding sentence", () => {
    expect(parseTalkInline("练了**深蹲**和硬拉")).toEqual([
      { text: "练了", bold: false, code: false },
      { text: "深蹲", bold: true, code: false },
      { text: "和硬拉", bold: false, code: false },
    ]);
  });

  it("treats an unclosed bold marker as bold while the word is still arriving", () => {
    expect(parseTalkInline("今天**深")).toEqual([
      { text: "今天", bold: false, code: false },
      { text: "深", bold: true, code: false },
    ]);
    expect(parseTalkInline("今天**")).toEqual([
      { text: "今天**", bold: false, code: false },
    ]);
  });

  it("groups list lines and drops the raw marker", () => {
    const blocks = parseTalkMarkdown("先热身\n- 深蹲\n- **硬拉**\n1. 划船");
    expect(blocks.map((block) => block.kind)).toEqual(["p", "ul", "ol"]);
    const list = blocks[1];
    expect(list?.kind).toBe("ul");
    if (list?.kind === "ul") {
      expect(list.items[0]).toEqual([{ text: "深蹲", bold: false, code: false }]);
      expect(list.items[1]).toEqual([{ text: "硬拉", bold: true, code: false }]);
    }
  });

  it("reads a fenced block and a heading without the hash marks", () => {
    const blocks = parseTalkMarkdown("## 今天\n```\n60kg\n```\n[记录](https://example.com)");
    expect(blocks[0]).toEqual({
      kind: "h",
      spans: [{ text: "今天", bold: false, code: false }],
    });
    expect(blocks[1]).toEqual({ kind: "pre", text: "60kg" });
    expect(blocks[2]).toEqual({
      kind: "p",
      spans: [{ text: "记录", bold: false, code: false }],
    });
  });
});
