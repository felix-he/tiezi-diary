/** 用户主动保存的长期记忆、模型可见范围和按账号执行的内容删除。 */
import { getDb, nowIso } from "./db";
import { logEvent, sanitizeError } from "./logger";
import { advanceJournalDraftRevision, getJournalDraft, JournalError, type JournalChatMessage, type Thread } from "./journal-service";
import { isJournalPhotoRef, type JournalSnapshot } from "./markdown-diary";

/** 删除原话时一并删除依赖它的记忆，不保留被遗忘内容的副本。 */
export function initializeJournalMemory(db: Pick<ReturnType<typeof getDb>, "exec">): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS journal_memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_message_id INTEGER NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_journal_memories_user ON journal_memories(user_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS journal_hidden_messages (
      message_id INTEGER PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE
    );
  `);
}

/** 只返回当前账号明确保存的记忆，用户可以按来源核对。 */
export function listJournalMemories(userId: number) {
  return getDb().prepare(`
    SELECT id, content, source_message_id AS sourceMessageId, updated_at AS updatedAt
      FROM journal_memories WHERE user_id=? ORDER BY updated_at DESC, id DESC
  `).all(userId);
}

/** 上下文限制在近期确认的记忆，来源仅用于核对，不授权模型采取行动。 */
export function journalMemoryContext(userId: number, threadId: string): string {
  const rows = getDb().prepare(`
    SELECT m.content, m.source_message_id AS sourceMessageId, c.thread_id AS sourceDate
      FROM journal_memories m JOIN chat_messages c ON c.id=m.source_message_id
     WHERE m.user_id=? AND c.thread_id<=? ORDER BY m.updated_at DESC, m.id DESC LIMIT 12
  `).all(userId, threadId);
  return rows.length ? JSON.stringify(rows) : "";
}

/** 保留原始聊天供用户回看，模型忽略已被更正或遗忘的原话和同轮回复。 */
export function journalVisibleMessages(userId: number, messages: JournalChatMessage[]): JournalChatMessage[] {
  if (!messages.length) return [];
  const rows = getDb().prepare(`
    SELECT c.id,c.photo_refs_json FROM chat_messages c JOIN journal_hidden_messages h ON h.message_id=c.id
     WHERE c.user_id=? AND c.thread_id=?
  `).all(userId, messages[0].threadId);
  const hidden = new Set(rows.map((row) => Number(row.id)));
  const hiddenPhotos = new Set<string>(rows.flatMap((row) => JSON.parse(String(row.photo_refs_json)) as string[]));
  return messages.filter((message) => !hidden.has(message.id))
    .map((message) => ({ ...message, photoRefs: message.photoRefs.filter((ref) => !hiddenPhotos.has(ref)) }));
}

/** 每条原话可确认一条记忆。重试不能覆盖用户随后编辑的内容。 */
export function addJournalMemory(userId: number, sourceId: number, content: string): void {
  getDb().transaction(() => {
    const db = getDb();
    const source = db.prepare(`SELECT c.id FROM chat_messages c WHERE c.user_id=? AND c.id=? AND c.role='user'
      AND NOT EXISTS(SELECT 1 FROM journal_hidden_messages h WHERE h.message_id=c.id)`)
      .get(userId, sourceId);
    if (!source) throw new JournalError(404, "找不到这条原话");
    const prior = db.prepare("SELECT content FROM journal_memories WHERE source_message_id=?").get(sourceId);
    if (prior) {
      if (prior.content !== content) throw new JournalError(409, "这条消息已有记忆，请在记忆中编辑");
      return;
    }
    db.prepare("INSERT INTO journal_memories(user_id,source_message_id,content,updated_at) VALUES(?,?,?,?)")
      .run(userId, sourceId, content, nowIso());
  });
}

/** 隐去原始轮次和可能复述它的后续回复，同时保留完整聊天回看。 */
function hideTurn(userId: number, id: number, threadId: string, operationId: string): void {
  getDb().prepare(`
    INSERT OR IGNORE INTO journal_hidden_messages(message_id)
    SELECT id FROM chat_messages WHERE user_id=? AND ((thread_id=? AND operation_id=?) OR (role='assistant' AND id>?))
  `).run(userId, threadId, operationId, id);
}

/** 原图删除时，保留与照片同时发出的文字，隔离可能复述图像的回复。 */
function hidePhotoReplies(thread: Thread, originalId: number): void {
  getDb().prepare(`INSERT OR IGNORE INTO journal_hidden_messages(message_id)
    SELECT id FROM chat_messages WHERE user_id=? AND thread_id=? AND role='assistant' AND id>?`)
    .run(thread.userId, thread.threadId, originalId);
}

/** 只取草稿线程和修订号，供提交后记账，正文不写入日志。 */
function listDraftMeta(userId: number): { threadId: string; revision: number }[] {
  return getDb().prepare("SELECT thread_id, snapshot_json FROM journal_drafts WHERE user_id=?").all(userId).map((row) => {
    const snapshot = JSON.parse(String(row.snapshot_json)) as { revision?: number };
    return { threadId: String(row.thread_id), revision: Number(snapshot.revision ?? 0) };
  });
}

/** 事务提交后按草稿是否还在、修订号是否变化记录删除或更新。 */
function logDraftMutations(uid: number, before: { threadId: string; revision: number }[]): void {
  const after = new Map(listDraftMeta(uid).map((item) => [item.threadId, item.revision]));
  for (const item of before) {
    const revision = after.get(item.threadId);
    if (revision === undefined) logEvent("info", "journal_draft_delete", { uid, threadId: item.threadId, revision: item.revision });
    else if (revision !== item.revision) logEvent("info", "journal_draft_update", { uid, threadId: item.threadId, revision });
  }
}

/** 用户更正或遗忘时阻止旧上下文的在途回复再次写入。 */
export function changeJournalMemory(userId: number, id: number, content?: string): void {
  const drafts = listDraftMeta(userId);
  getDb().transaction(() => {
    const db = getDb();
    const source = db.prepare(`
      SELECT c.id,c.thread_id,c.operation_id FROM journal_memories m JOIN chat_messages c ON c.id=m.source_message_id
       WHERE m.user_id=? AND m.id=?
    `).get(userId, id);
    if (!source) throw new JournalError(404, "这条记忆不存在");
    hideTurn(userId, Number(source.id), String(source.thread_id), String(source.operation_id));
    if (content === undefined) db.prepare("DELETE FROM journal_memories WHERE id=?").run(id);
    else db.prepare("UPDATE journal_memories SET content=?,updated_at=? WHERE id=?").run(content, nowIso(), id);
    invalidatePrivacy(userId, Number(source.id), String(source.thread_id));
  });
  logDraftMutations(userId, drafts);
}

/** 明确隐去或解除单条消息。记忆单独管理，隐去时移除依赖该原话的旧记忆。 */
export function setJournalChatVisibility(userId: number, messageId: number, hidden: boolean): void {
  const drafts = listDraftMeta(userId);
  getDb().transaction(() => {
    const db = getDb();
    const row = db.prepare("SELECT * FROM chat_messages WHERE user_id=? AND id=?").get(userId, messageId);
    if (!row) throw new JournalError(404, "这条消息不存在");
    if (hidden) {
      if (row.role === "user") {
        hideTurn(userId, messageId, String(row.thread_id), String(row.operation_id));
        db.prepare("DELETE FROM journal_memories WHERE source_message_id=?").run(messageId);
      } else db.prepare("INSERT OR IGNORE INTO journal_hidden_messages VALUES(?)").run(messageId);
      invalidatePrivacy(userId, messageId, String(row.thread_id));
      return;
    }
    db.prepare("DELETE FROM journal_hidden_messages WHERE message_id=?").run(messageId);
    if (row.role === "user") {
      db.prepare(`DELETE FROM journal_hidden_messages WHERE message_id IN (
        SELECT id FROM chat_messages WHERE user_id=? AND thread_id=? AND operation_id=? AND role='assistant'
      )`).run(userId, row.thread_id, row.operation_id);
    }
  });
  if (hidden) logDraftMutations(userId, drafts);
}

/** 聊天日期不依赖是否已经写成日记。 */
export function journalThreads(userId: number): string[] {
  return getDb().prepare("SELECT DISTINCT thread_id FROM chat_messages WHERE user_id=? ORDER BY thread_id DESC")
    .all(userId).map((row) => String(row.thread_id));
}

/** 仅保留操作号防止旧请求重放。删除工作要在移除原消息前撤销尚未写完的回合。 */
function invalidateReceipts({ userId, threadId }: Thread): void {
  getDb().prepare(`
    UPDATE journal_operations SET result_json=NULL,request_hash='' WHERE user_id=? AND thread_id=?
  `).run(userId, threadId);
}

/** 清除会复述隐去来源的草稿和回执，撤销已经读取旧记忆但尚未提交的回合。 */
function invalidatePrivacy(userId: number, sourceId: number, threadId: string): void {
  const db = getDb();
  db.prepare(`UPDATE journal_operations SET result_json=NULL,request_hash='' WHERE user_id=? AND (
    result_json IS NULL OR thread_id=? OR EXISTS (
      SELECT 1 FROM json_tree(result_json) j WHERE j.type='text' AND j.value=? AND
        (j.path LIKE '%.sourceMessageIds' OR j.path='$.sourceMessageIds')
    ) OR EXISTS (
      SELECT 1 FROM json_each(result_json,'$.messages') m
      WHERE json_extract(m.value,'$.role')='assistant' AND json_extract(m.value,'$.id')>?
    ))`).run(userId, threadId, String(sourceId), sourceId);
  db.prepare(`DELETE FROM journal_drafts AS d WHERE user_id=? AND EXISTS (
    SELECT 1 FROM json_each(d.snapshot_json,'$.sourceMessageIds') s WHERE s.value=?
  )`).run(userId, String(sourceId));
}

/** 当前快照只保留有效引用，独立正文继续可读但标记为不可复用。 */
function cleanCurrentDocuments({ userId, threadId }: Thread, removed: Set<string>, photoRef?: string): void {
  const db = getDb();
  const rows = db.prepare("SELECT id,snapshot_json FROM journal_documents WHERE user_id=? AND (thread_id=? OR ?=1)")
    .all(userId, threadId, Number(removed.size > 0));
  const update = db.prepare("UPDATE journal_documents SET snapshot_json=?,excluded=1 WHERE id=? AND user_id=?");
  for (const row of rows) {
    const snapshot: JournalSnapshot = JSON.parse(String(row.snapshot_json));
    const sourceMessageIds = snapshot.sourceMessageIds.filter((id) => !removed.has(id));
    const photoRefs = snapshot.photoRefs.filter((ref) => ref !== photoRef);
    if (sourceMessageIds.length === snapshot.sourceMessageIds.length && photoRefs.length === snapshot.photoRefs.length) continue;
    update.run(JSON.stringify({ ...snapshot, sourceMessageIds, photoRefs }), row.id, userId);
  }
}

/** 聊天、草稿或当前日记仍使用的照片保留，未提交的上传不在清理范围。 */
function clearOrphanPhotos({ userId, threadId }: Thread): void {
  getDb().prepare(`
    DELETE FROM journal_media WHERE user_id=? AND thread_id=? AND ref NOT IN (
      SELECT p.value FROM chat_messages c, json_each(c.photo_refs_json) p
        WHERE c.user_id=? AND c.thread_id=?
      UNION SELECT p.value FROM journal_drafts d, json_each(d.snapshot_json,'$.photoRefs') p
        WHERE d.user_id=? AND d.thread_id=?
      UNION SELECT p.value FROM journal_documents d, json_each(d.snapshot_json,'$.photoRefs') p
        WHERE d.user_id=? AND d.thread_id=? AND d.excluded=0
    )
  `).run(userId, threadId, userId, threadId, userId, threadId, userId, threadId);
}

/** 已删原话不能从衍生草稿找回，独立入册的正文按用户要求单独管理。 */
function clearDraft({ userId, threadId }: Thread): void {
  getDb().prepare("DELETE FROM journal_drafts WHERE user_id=? AND thread_id=?").run(userId, threadId);
}

/** 删除一条消息或整日聊天。删除用户原话时，铁子同轮回复仍可见但不再进入模型。 */
export function removeJournalChat(userId: number, target: number | string): void {
  let threadId = "";
  const drafts = listDraftMeta(userId);
  try {
    getDb().transaction(() => {
      const db = getDb();
      const byId = typeof target === "number";
      const rows = db.prepare(`
        SELECT id,thread_id,operation_id,role FROM chat_messages WHERE user_id=? AND ${byId ? "id" : "thread_id"}=?
      `).all(userId, target);
      if (!rows.length) throw new JournalError(404, "这段聊天不存在");
      const thread = { userId, threadId: String(rows[0].thread_id) };
      threadId = thread.threadId;
      const removed = new Set(rows.map((row) => String(row.id)));
      invalidateReceipts(thread);
      for (const row of rows) invalidatePrivacy(userId, Number(row.id), thread.threadId);
      if (byId && rows[0].role === "user") hideTurn(userId, Number(rows[0].id), thread.threadId, String(rows[0].operation_id));
      db.prepare(`DELETE FROM chat_messages WHERE user_id=? AND ${byId ? "id" : "thread_id"}=?`).run(userId, target);
      if (!byId || getJournalDraft(thread)?.sourceMessageIds.some((id) => removed.has(id))) clearDraft(thread);
      cleanCurrentDocuments(thread, removed);
      clearOrphanPhotos(thread);
    });
    logEvent("info", "journal_chat_delete", { uid: userId, threadId });
    logDraftMutations(userId, drafts);
  } catch (error) {
    if (!(error instanceof JournalError)) {
      logEvent("error", "journal_storage_fail", { uid: userId, threadId, error: sanitizeError(error) });
    }
    throw error;
  }
}

/** 删除消息中的照片时保留文字。图片全部删除的纯照片消息同步撤销。 */
function detachPhoto(thread: Thread, ref: string): Set<string> {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM chat_messages WHERE user_id=? AND thread_id=?")
    .all(thread.userId, thread.threadId);
  const removed = new Set<string>();
  for (const row of rows) {
    const refs: string[] = JSON.parse(String(row.photo_refs_json));
    if (!refs.includes(ref)) continue;
    invalidatePrivacy(thread.userId, Number(row.id), thread.threadId);
    hidePhotoReplies(thread, Number(row.id));
    db.prepare("DELETE FROM journal_memories WHERE source_message_id=?").run(row.id);
    const remaining = refs.filter((item) => item !== ref);
    if (remaining.length || String(row.content).trim()) {
      db.prepare("UPDATE chat_messages SET photo_refs_json=? WHERE id=?").run(JSON.stringify(remaining), row.id);
    } else {
      db.prepare("DELETE FROM chat_messages WHERE id=?").run(row.id);
      removed.add(String(row.id));
    }
  }
  return removed;
}

/** 显式删除照片覆盖原图及所有附件引用，正文不会因删图被模型重写。 */
export function removeJournalPhoto(userId: number, ref: string): void {
  let threadId: string | undefined;
  const drafts = listDraftMeta(userId);
  try {
    getDb().transaction(() => {
      const db = getDb();
      const photo = isJournalPhotoRef(ref) && db.prepare("SELECT thread_id FROM journal_media WHERE user_id=? AND ref=?").get(userId, ref);
      if (!photo) throw new JournalError(404, "照片不存在");
      if (photo.thread_id) {
        const thread = { userId, threadId: String(photo.thread_id) };
        threadId = thread.threadId;
        invalidateReceipts(thread);
        const removed = detachPhoto(thread, ref);
        cleanCurrentDocuments(thread, removed, ref);
        const draft = getJournalDraft(thread);
        if (draft && (draft.photoRefs.includes(ref) || draft.sourceMessageIds.some((id) => removed.has(id)))) {
          draft.photoRefs = draft.photoRefs.filter((item) => item !== ref);
          draft.sourceMessageIds = draft.sourceMessageIds.filter((id) => !removed.has(id));
          draft.revision = advanceJournalDraftRevision(thread, draft.revision);
          db.prepare("UPDATE journal_drafts SET snapshot_json=? WHERE user_id=? AND thread_id=?")
            .run(JSON.stringify(draft), userId, thread.threadId);
        }
      }
      db.prepare("DELETE FROM journal_media WHERE user_id=? AND ref=?").run(userId, ref);
    });
    logEvent("info", "journal_photo_delete", { uid: userId, ...(threadId ? { threadId } : {}) });
    logDraftMutations(userId, drafts);
  } catch (error) {
    if (!(error instanceof JournalError)) {
      logEvent("error", "journal_storage_fail", { uid: userId, error: sanitizeError(error) });
    }
    throw error;
  }
}

/** 删除整篇日记前核对客户端看到的修订号。原始聊天独立保留。 */
export function removeJournalDocument(userId: number, id: number, expectedRevision: number): void {
  let threadId = "";
  const drafts = listDraftMeta(userId);
  try {
    getDb().transaction(() => {
      const db = getDb();
      const row = db.prepare("SELECT thread_id,revision FROM journal_documents WHERE id=? AND user_id=?").get(id, userId);
      if (!row) throw new JournalError(404, "日记不存在");
      if (row.revision !== expectedRevision) throw new JournalError(409, "日记有新版本，请刷新后再删除");
      const thread = { userId, threadId: String(row.thread_id) };
      threadId = thread.threadId;
      invalidateReceipts(thread);
      clearDraft(thread);
      db.prepare("DELETE FROM journal_documents WHERE id=?").run(id);
      clearOrphanPhotos(thread);
    });
    logEvent("info", "journal_document_delete", { uid: userId, threadId, documentId: id });
    logDraftMutations(userId, drafts);
  } catch (error) {
    if (!(error instanceof JournalError)) {
      logEvent("error", "journal_storage_fail", { uid: userId, documentId: id, error: sanitizeError(error) });
    }
    throw error;
  }
}
