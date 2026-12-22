/** Markdown 日记领域契约，保存时原样保留正文和有序引用。 */

export const MARKDOWN_DIARY_MAX_LENGTH = 100_000;

export type JournalSnapshot = {
  markdown: string;
  title?: string;
  sourceMessageIds: string[];
  photoRefs: string[];
};

// 模型负责标注主观表述。少量高信号措辞用于捕捉未标注的常见情况。
const subjectiveCue = /感觉|感到|觉得|心情|成就感|满足感|挺充实|很充实|很开心|很满足|很满意/;

/** 模型新增的主观表达必须逐字来自采用的原话，原稿中的措辞可照录。 */
export function hasGroundedJournalSubjectivity(snapshot: JournalSnapshot, quotes: unknown,
  sources: readonly string[], prior?: JournalSnapshot): boolean {
  const text = [snapshot.title, snapshot.markdown].filter(Boolean).join("\n");
  const previous = [prior?.title, prior?.markdown].filter(Boolean).join("\n");
  if (!Array.isArray(quotes) || !quotes.every((quote): quote is string =>
    typeof quote === "string" && Boolean(quote.trim()) && text.includes(quote) &&
    (previous.includes(quote) || sources.some((source) => source.includes(quote))))) return false;
  return text.split(/[。！？；，、!?;\n]/).every((segment) => {
    const wording = segment.replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+\.)\s+)*/, "").trim();
    return !subjectiveCue.test(wording) || previous.includes(wording) || quotes.some((quote) => quote.includes(wording));
  });
}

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

/** 校验完整快照。更新可以主动移除已有图片、来源或标题。 */
export function validateJournalSnapshot(input: Record<string, unknown>): JournalSnapshot {
  const { markdown, title } = input;
  if (typeof markdown !== "string" || !markdown.trim() || markdown.length > MARKDOWN_DIARY_MAX_LENGTH || markdown.includes("\0")) {
    throw new TypeError("日记正文为空或超出长度限制");
  }
  if (title !== undefined && (typeof title !== "string" || title.length > 200 || title.includes("\0"))) {
    throw new TypeError("日记标题无效");
  }
  return {
    markdown,
    ...(title === undefined ? {} : { title }),
    sourceMessageIds: journalReferences(input.sourceMessageIds, false),
    photoRefs: journalReferences(input.photoRefs, true),
  };
}
