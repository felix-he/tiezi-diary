/** Markdown 日记领域契约，保存时原样保留正文和有序引用。 */

export const MARKDOWN_DIARY_MAX_LENGTH = 100_000;

/** 列表标题从正文第一句截短时的最大字符数（约 18–24 个汉字）。 */
export const JOURNAL_LIST_TITLE_MAX = 24;

/** 去掉简单 Markdown 后取第一句，供无一级标题且无 title 的旧稿展示。 */
export function inferJournalListTitle(markdownBody: string): string {
  const plain = markdownBody.split(/\r?\n/).map((line) => line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+[.)]|>)\s+/, "")
    .replace(/[*_`]/g, "").trim()).find(Boolean) ?? "";
  if (!plain) return "";
  const first = /[。.!！?？…]/.test(plain) ? (plain.split(/[。.!！?？…]+/)[0]?.trim() ?? plain) : plain;
  return Array.from(first).slice(0, JOURNAL_LIST_TITLE_MAX).join("");
}

export type JournalSnapshot = {
  markdown: string;
  title?: string;
  sourceMessageIds: string[];
  photoRefs: string[];
};

/** 校验不透明媒体 ID，避免将文件路径和外部地址当成私有引用。 */
export function isJournalPhotoRef(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
}

/** 校验消息或图片引用，并确认列表没有重复。 */
export function journalReferences(value: unknown, photos: boolean): string[] {
  const limit = photos ? 80 : 500;
  if (!Array.isArray(value) || value.length > limit || new Set(value).size !== value.length ||
      !value.every((id) => photos ? isJournalPhotoRef(id) : typeof id === "string" && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)))) {
    throw new TypeError(photos ? "照片引用无效" : "消息来源无效");
  }
  return value as string[];
}

export type ValidateJournalSnapshotOptions = { requireTitle?: boolean };

/** 校验完整快照。更新可以主动移除已有图片、来源或标题；新草稿可要求非空 title。 */
export function validateJournalSnapshot(
  input: Record<string, unknown>,
  options?: ValidateJournalSnapshotOptions,
): JournalSnapshot {
  const { markdown, title } = input;
  if (typeof markdown !== "string" || !markdown.trim() || markdown.length > MARKDOWN_DIARY_MAX_LENGTH || markdown.includes("\0")) {
    throw new TypeError("日记正文为空或超出长度限制");
  }
  if (options?.requireTitle) {
    if (typeof title !== "string" || !title.trim() || title.length > 200 || title.includes("\0")) {
      throw new TypeError("日记标题无效");
    }
  } else if (title !== undefined && (typeof title !== "string" || title.length > 200 || title.includes("\0"))) {
    throw new TypeError("日记标题无效");
  }
  return {
    markdown,
    ...(title === undefined ? {} : { title }),
    sourceMessageIds: journalReferences(input.sourceMessageIds, false),
    photoRefs: journalReferences(input.photoRefs, true),
  };
}