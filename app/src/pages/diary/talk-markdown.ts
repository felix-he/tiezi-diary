/** 聊着写气泡里的轻量 Markdown。只覆盖模型口语里常见的标记。 */

export type TalkMdSpan = {
  text: string;
  bold: boolean;
  code: boolean;
};

export type TalkMdBlock =
  | { kind: "p"; spans: TalkMdSpan[] }
  | { kind: "h"; spans: TalkMdSpan[] }
  | { kind: "ul"; items: TalkMdSpan[][] }
  | { kind: "ol"; items: { n: string; spans: TalkMdSpan[] }[] }
  | { kind: "pre"; text: string };

function pushSpan(spans: TalkMdSpan[], text: string, bold: boolean, code: boolean): void {
  if (!text) return;
  const prev = spans[spans.length - 1];
  if (prev && prev.bold === bold && prev.code === code) {
    prev.text += text;
    return;
  }
  spans.push({ text, bold, code });
}

/** 行内：**粗体**、`代码`、[文字](链接)。未闭合的 ** 先按粗体画，行尾单独的 ** 先留着。 */
export function parseTalkInline(input: string): TalkMdSpan[] {
  const src = input
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  const spans: TalkMdSpan[] = [];
  let buf = "";
  let bold = false;
  let i = 0;

  const flush = () => {
    pushSpan(spans, buf, bold, false);
    buf = "";
  };

  while (i < src.length) {
    const marker = src.startsWith("**", i) ? "**" : src.startsWith("__", i) ? "__" : "";
    if (marker) {
      const rest = src.slice(i + 2);
      const closeAt = rest.indexOf(marker);
      if (closeAt !== -1) {
        flush();
        bold = !bold;
        i += 2;
        continue;
      }
      if (bold) {
        flush();
        bold = false;
        i += 2;
        continue;
      }
      if (!rest) {
        buf += marker;
        i += 2;
        continue;
      }
      flush();
      bold = true;
      i += 2;
      continue;
    }
    if (src[i] === "`") {
      const closeAt = src.indexOf("`", i + 1);
      if (closeAt === -1) {
        buf += "`";
        i += 1;
        continue;
      }
      flush();
      pushSpan(spans, src.slice(i + 1, closeAt), false, true);
      i = closeAt + 1;
      continue;
    }
    buf += src[i];
    i += 1;
  }
  flush();
  return spans;
}

function isBullet(line: string): boolean {
  return /^[-*]\s+/.test(line);
}

function orderedItem(line: string): { n: string; body: string } | null {
  const matched = /^(\d+)\.\s+(.*)$/.exec(line);
  if (!matched) return null;
  return { n: matched[1], body: matched[2] };
}

export function parseTalkMarkdown(source: string): TalkMdBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: TalkMdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.startsWith("```")) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) {
        body.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: "pre", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: "h", spans: parseTalkInline(heading[2] ?? "") });
      i += 1;
      continue;
    }
    if (isBullet(line)) {
      const items: TalkMdSpan[][] = [];
      while (i < lines.length && isBullet(lines[i] ?? "")) {
        items.push(parseTalkInline((lines[i] ?? "").replace(/^[-*]\s+/, "")));
        i += 1;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }
    if (orderedItem(line)) {
      const items: { n: string; spans: TalkMdSpan[] }[] = [];
      while (i < lines.length) {
        const item = orderedItem(lines[i] ?? "");
        if (!item) break;
        items.push({ n: item.n, spans: parseTalkInline(item.body) });
        i += 1;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }
    blocks.push({ kind: "p", spans: parseTalkInline(line) });
    i += 1;
  }
  return blocks.filter((block) => {
    if (block.kind === "pre") return block.text.length > 0;
    if (block.kind === "ul") return block.items.some((item) => item.length > 0);
    if (block.kind === "ol") return block.items.some((item) => item.spans.length > 0);
    return block.spans.length > 0;
  });
}
