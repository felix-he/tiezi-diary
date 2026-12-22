/** 选择有界的当前聊天和用户问到的历史经历。 */
import { addDaysYmd } from "./admin-time";
import { getDb } from "./db";
import { journalVisibleMessages } from "./journal-memory";
import { canReuseJournalDocument, getJournalDocument, listJournalMessages, type JournalChatMessage, type Thread } from "./journal-service";

/** 保留整天的用户证据，并限制早期铁子回复占用的输入。 */
export function journalModelMessages(thread: Thread, maximumId: number): JournalChatMessage[] {
  const messages = journalVisibleMessages(thread.userId, listJournalMessages(thread, -1, maximumId));
  const recent = new Set(messages.filter((message) => message.role === "assistant").slice(-12).map((message) => message.id));
  return messages.filter((message) => message.role === "user" || recent.has(message.id));
}

/** 仅在回顾、查询往事或比较训练时附带相应日期的已存资料。 */
export function journalHistory(input: Thread & { content: string }): string {
  const { userId, threadId, content } = input;
  const exact = /\b\d{4}-\d{2}-\d{2}\b/.exec(content)?.[0] ??
    (content.includes("前天") ? addDaysYmd(threadId, -2) : content.includes("昨天") ? addDaysYmd(threadId, -1) : undefined);
  if (!exact && !/上次|之前|以前|最近|上周|过去|回顾|历史|对比|进步/.test(content)) return "";
  const dates = getDb().prepare(`SELECT thread_id FROM (
    SELECT thread_id FROM journal_documents WHERE user_id=?
    UNION SELECT thread_id FROM chat_messages WHERE user_id=?
  ) WHERE ${exact ? "thread_id=? AND thread_id<?" : "thread_id<?"} ORDER BY thread_id DESC LIMIT 4`)
    .all(userId, userId, ...(exact ? [exact] : []), threadId);
  const history = dates.map(({ thread_id }) => {
    const date = String(thread_id);
    const document = getJournalDocument({ userId, threadId: date });
    const messages = journalVisibleMessages(userId, listJournalMessages({ userId, threadId: date }, 16))
      .filter((message) => message.role === "user" && message.content.trim())
      .map(({ id, content }) => ({ messageId: String(id), content: content.slice(0, 800) }));
    return { date, messages, ...(document && canReuseJournalDocument(document) ? {
      diary: document.markdown.slice(0, 2000), sourceMessageIds: document.sourceMessageIds,
    } : {}) };
  });
  return history.length ? JSON.stringify(history) : "";
}
