/** 从正式 Markdown 快照生成标题、列表摘录和可重建的进步数据。 */
import type { JournalDocument } from "@/services/journal";
import { distinctDiarySummary } from "@/utils/diary-preview";

/** 路由只使用业务日期，云端数字 ID 仅用于读写接口。 */
export function journalLocalId(threadId: string): string {
  return `d-${threadId}`;
}

const LIST_TITLE_MAX = 24;

/** 与分享卡一致：无 H1 且无 title 时用正文第一句截短作列表标题。 */
function inferJournalListTitle(markdownBody: string): string {
  const plain = markdownBody.split(/\r?\n/).map((line) => line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+[.)]|>)\s+/, "")
    .replace(/[*_`]/g, "").trim()).find(Boolean) ?? "";
  if (!plain) return "";
  const first = /[。.!！?？…]/.test(plain) ? (plain.split(/[。.!！?？…]+/)[0]?.trim() ?? plain) : plain;
  return Array.from(first).slice(0, LIST_TITLE_MAX).join("");
}

/** 提取 Markdown 开头的一级标题，其余正文保留原有格式。 */
export function journalText(document: Pick<JournalDocument, "markdown" | "title">) {
  const heading = /^\s*#[ \t]+([^\r\n]+)(?:\r?\n|$)/.exec(document.markdown);
  const body = heading ? document.markdown.slice(heading[0].length) : document.markdown;
  const title = heading?.[1].trim() || document.title?.trim() || inferJournalListTitle(body) || "训练日记";
  const excerpt = body.split(/\r?\n/).map((line) => line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+[.)]|>)\s+/, "")
    .replace(/[*_`]/g, "").trim()).find(Boolean) ?? "";
  return { title, body, summary: distinctDiarySummary(title, Array.from(excerpt).slice(0, 100).join("")) };
}

/** 隐去来源时保留日记入口，列表不复述原文或显示附件。 */
export function journalSummary(document: JournalDocument) {
  if (document.excluded) return { title: "训练日记", summary: "", photoRef: undefined };
  const { title, summary } = journalText(document);
  return { title, summary, photoRef: document.photoRefs[0] };
}

/** 只汇总明确写出的日总训练容量，组次叙述和无法确定范围的数值保留未知。 */
export function journalVolumeKg(markdown: string): number | undefined {
  let volume: number | undefined;
  let inCode = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) inCode = !inCode;
    if (inCode) continue;
    const match = /^(?:[-*+]\s+)?(?:总训练容量|训练总容量|训练容量|总训练量)[：:]\s*(\d+(?:\.\d+)?)\s*(?:kg|公斤|千克)\s*[。.]?$/i.exec(line.trim().replace(/\*\*/g, ""));
    if (!match) continue;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || (volume !== undefined && volume !== amount)) return;
    volume = amount;
  }
  return volume;
}
