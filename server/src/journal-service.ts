/** 处理日期会话、来源校验、当前日记快照和可重放的写入。 */
import { createHash } from "node:crypto";
import { getDb, nowIso } from "./db";
import { logEvent, sanitizeError } from "./logger";
import { recordJournalModelWrite } from "./plan-service";
import { isJournalPhotoRef, journalReferences, validateJournalSnapshot, type JournalSnapshot } from "./markdown-diary";

export type JournalChatMessage = {
  id: number;
  threadId: string;
  operationId: string;
  role: "user" | "assistant";
  content: string;
  photoRefs: string[];
  createdAt: string;
  hidden?: true;
};
export type JournalDraft = JournalSnapshot & { revision: number; baseRevision: number; modelWritten?: boolean };
export type JournalDocument = JournalSnapshot & {
  id: number; userId: number; threadId: string; businessDate: string;
  revision: number; createdAt: string; updatedAt: string;
  excluded?: true;
};
export type Thread = { userId: number; threadId: string };
export type Operation = Thread & { operationId: string };
export type Versions = { expectedRevision: number; draftRevision: number };

export type JournalFailReason =
  | "empty_reply"
  | "timeout"
  | "stream"
  | "provider"
  | "persist"
  | "draft_invalid";

export type JournalFailFlags = {
  failReason?: JournalFailReason;
  hadReply?: boolean;
  hadDraft?: boolean;
  hadSave?: boolean;
};

export class JournalError extends Error {
  readonly failReason?: JournalFailReason;
  readonly hadReply?: boolean;
  readonly hadDraft?: boolean;
  readonly hadSave?: boolean;

  /** 只把显式定义的业务错误返回客户端。 */
  constructor(readonly status: number, message: string, flags?: JournalFailFlags) {
    super(message);
    if (flags?.failReason) this.failReason = flags.failReason;
    if (typeof flags?.hadReply === "boolean") this.hadReply = flags.hadReply;
    if (typeof flags?.hadDraft === "boolean") this.hadDraft = flags.hadDraft;
    if (typeof flags?.hadSave === "boolean") this.hadSave = flags.hadSave;
  }
}

/** 校验公历日期，拒绝 JavaScript 自动进位后的日期。 */
export function journalDay(value: unknown): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value);
    if (Number.isFinite(+date) && date.toISOString().slice(0, 10) === value) return value;
  }
  throw new JournalError(400, "训练日期无效");
}

/** 校验操作 ID 和需要对比的版本号。 */
export function journalOperation(body: Record<string, unknown>, userId: number): Operation & Versions {
  const { operationId, expectedRevision, draftRevision } = body;
  if (typeof operationId !== "string" || !/^[\w-]{1,128}$/.test(operationId) ||
      typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      typeof draftRevision !== "number" || !Number.isSafeInteger(draftRevision) || draftRevision < 0) {
    throw new JournalError(400, "操作 ID 或版本无效");
  }
  return { userId, threadId: journalDay(body.threadId), operationId, expectedRevision, draftRevision };
}

/** 按指定线程读取已提交原话，保留服务端顺序。 */
export function listJournalMessages({ userId, threadId }: Thread, limit = -1, maximumId = Number.MAX_SAFE_INTEGER): JournalChatMessage[] {
  return getDb().prepare(
    "SELECT c.*, EXISTS(SELECT 1 FROM journal_hidden_messages h WHERE h.message_id=c.id) AS hidden FROM chat_messages c WHERE c.user_id=? AND c.thread_id=? AND c.id<=? ORDER BY c.id DESC LIMIT ?",
  ).all(userId, threadId, maximumId, limit).reverse().map(readMessage);
}

/** 返回刚插入的消息，角色始终由服务端传入。 */
export function insertJournalMessage(
  { userId, threadId, operationId }: Operation,
  role: JournalChatMessage["role"], content: string, photoRefs: string[],
): JournalChatMessage {
  const createdAt = nowIso();
  const { lastInsertRowid: id } = getDb().prepare(
    "INSERT INTO chat_messages(user_id,thread_id,operation_id,role,content,photo_refs_json,created_at) VALUES(?,?,?,?,?,?,?)",
  ).run(userId, threadId, operationId, role, content, JSON.stringify(photoRefs), createdAt);
  return { id, threadId, operationId, role, content, photoRefs, createdAt };
}

/** 同操作重试从服务端取回原请求，避免重复保存原话。 */
export function findJournalUserMessage({ userId, operationId }: Operation): JournalChatMessage | undefined {
  const row = getDb().prepare("SELECT * FROM chat_messages WHERE user_id=? AND operation_id=? AND role='user'")
    .get(userId, operationId);
  return row && readMessage(row);
}

/** 解码数据库自身写入的消息。 */
function readMessage(row: Record<string, unknown>): JournalChatMessage {
  return {
    id: Number(row.id), threadId: String(row.thread_id), operationId: String(row.operation_id),
    role: row.role as JournalChatMessage["role"], content: String(row.content),
    photoRefs: JSON.parse(String(row.photo_refs_json)), createdAt: String(row.created_at),
    ...(row.hidden ? { hidden: true } : {}),
  };
}

/** 读取跨设备可恢复的未发布稿。 */
export function getJournalDraft({ userId, threadId }: Thread): JournalDraft | null {
  const row = getDb().prepare("SELECT snapshot_json FROM journal_drafts WHERE user_id=? AND thread_id=?")
    .get(userId, threadId);
  return row ? JSON.parse(String(row.snapshot_json)) : null;
}

/** 账户列表只返回每篇日记当前保存的快照。 */
export function listJournalDocuments(userId: number): JournalDocument[] {
  return getDb().prepare("SELECT * FROM journal_documents WHERE user_id=? ORDER BY thread_id DESC").all(userId).map(readDocument);
}

/** 按账号读取日记，外部账号无法探测文档 ID。 */
export function getJournalDocumentById(userId: number, documentId: number): JournalDocument {
  const row = getDb().prepare("SELECT * FROM journal_documents WHERE user_id=? AND id=?").get(userId, documentId);
  if (!row) throw new JournalError(404, "日记不存在");
  return readDocument(row);
}

/** 查找线程所属的唯一正式文档。 */
export function getJournalDocument({ userId, threadId }: Thread): JournalDocument | undefined {
  const row = getDb().prepare("SELECT * FROM journal_documents WHERE user_id=? AND thread_id=?").get(userId, threadId);
  return row && readDocument(row);
}

/** 映射当前快照，并按来源状态标记是否可用于模型和分享。 */
function readDocument(row: Record<string, unknown>): JournalDocument {
  const document: JournalDocument = {
    ...JSON.parse(String(row.snapshot_json)), id: Number(row.id), userId: Number(row.user_id),
    threadId: String(row.thread_id), businessDate: String(row.thread_id), revision: Number(row.revision),
    createdAt: String(row.created_at), updatedAt: String(row.updated_at),
  };
  return canReuseJournalDocument(document) ? document : { ...document, excluded: true };
}

/** 校验照片归属并返回本轮需要锁定的新照片张数，不修改媒体归属。 */
export function previewJournalPhotos({ userId, threadId }: Thread, refs: string[]): number {
  const db = getDb();
  const find = db.prepare("SELECT thread_id FROM journal_media WHERE ref=? AND user_id=?");
  let count = 0;
  for (const ref of refs) {
    const row = isJournalPhotoRef(ref) && find.get(ref, userId);
    if (!row || (row.thread_id !== null && row.thread_id !== threadId)) {
      throw new JournalError(400, "照片不属于当前会话");
    }
    if (row.thread_id === null) count++;
  }
  return count;
}

/** 将新上传照片锁定到首次使用它的会话，阻止跨账号和跨线程复用。 */
export function claimJournalPhotos({ userId, threadId }: Thread, refs: string[]): number {
  const db = getDb();
  const find = db.prepare("SELECT thread_id FROM journal_media WHERE ref=? AND user_id=?");
  const update = db.prepare("UPDATE journal_media SET thread_id=? WHERE ref=? AND user_id=?");
  let count = 0;
  for (const ref of refs) {
    const row = isJournalPhotoRef(ref) && find.get(ref, userId);
    if (!row || (row.thread_id !== null && row.thread_id !== threadId)) {
      throw new JournalError(400, "照片不属于当前会话");
    }
    if (row.thread_id !== null) continue;
    update.run(threadId, ref, userId);
    count++;
  }
  return count;
}

/** 核对来源是账号范围内可用的原话，所选照片仍须归属当前日记。 */
export function verifyJournalSources({ userId, threadId }: Thread, snapshot: JournalSnapshot): void {
  const find = getDb().prepare(`SELECT c.thread_id,c.photo_refs_json FROM chat_messages c
    WHERE c.user_id=? AND c.thread_id<=? AND c.id=? AND c.role='user'
    AND NOT EXISTS(SELECT 1 FROM journal_hidden_messages h WHERE h.message_id=c.id)`);
  const linkedPhotos = new Set<string>();
  for (const messageId of snapshot.sourceMessageIds) {
    const row = find.get(userId, threadId, Number(messageId));
    if (!row) throw new JournalError(400, "日记引用了无权使用的消息");
    if (row.thread_id !== threadId) continue;
    for (const ref of JSON.parse(String(row.photo_refs_json)) as string[]) linkedPhotos.add(ref);
  }
  const published = getDb().prepare(`SELECT DISTINCT media.ref FROM journal_documents d,
    json_each(d.snapshot_json,'$.photoRefs') ref
    JOIN journal_media media ON media.ref=ref.value AND media.user_id=d.user_id AND media.thread_id=d.thread_id
    WHERE d.user_id=? AND d.thread_id=?`).all(userId, threadId);
  for (const { ref } of published) linkedPhotos.add(String(ref));
  const hiddenPhoto = getDb().prepare(`SELECT 1 FROM chat_messages c JOIN journal_hidden_messages h ON h.message_id=c.id,
    json_each(c.photo_refs_json) p WHERE c.user_id=? AND c.thread_id=? AND p.value=? LIMIT 1`);
  if (snapshot.photoRefs.some((ref) => !linkedPhotos.has(ref) || hiddenPhoto.get(userId, threadId, ref))) {
    throw new JournalError(400, "照片不属于日记选用的消息来源");
  }
}

/** 后续模型和分享遵循来源隐去，用户仍可回看原始日记。 */
export function canReuseJournalDocument(document: JournalDocument): boolean {
  const db = getDb();
  const row = db.prepare("SELECT excluded,snapshot_json FROM journal_documents WHERE id=? AND user_id=?")
    .get(document.id, document.userId);
  if (!row || Number(row.excluded)) return false;
  const blocked = db.prepare(`SELECT 1 FROM json_each(?,'$.sourceMessageIds') s
    JOIN journal_hidden_messages h ON h.message_id=CAST(s.value AS INTEGER)
    UNION ALL
    SELECT 1 FROM json_each(?,'$.photoRefs') p
      JOIN chat_messages c ON c.user_id=? AND c.thread_id=?
      JOIN journal_hidden_messages h ON h.message_id=c.id
      JOIN json_each(c.photo_refs_json) cp ON cp.value=p.value LIMIT 1`)
    .get(String(row.snapshot_json), String(row.snapshot_json), document.userId, document.threadId);
  return !blocked;
}

/** 给规范请求生成摘要，用相同 ID 重试必须匹配原来的动作、对象和内容。 */
export function readJournalOperation(operation: Operation, request: object): { hash: string; row?: { result_json: string | null } } {
  const hash = createHash("sha256").update(JSON.stringify(request)).digest("hex");
  const row = getDb().prepare("SELECT request_hash,result_json FROM journal_operations WHERE user_id=? AND operation_id=?")
    .get(operation.userId, operation.operationId);
  if (row && row.request_hash !== hash) throw new JournalError(409, "操作 ID 已用于另一项请求");
  return { hash, row: row as { result_json: string | null } | undefined };
}

/** 保留进行中操作，保存正式回执时更新同一个键。 */
export function writeJournalOperation({ userId, operationId, threadId }: Operation, hash: string, data?: object): void {
  getDb().prepare(
    "INSERT INTO journal_operations(user_id,operation_id,thread_id,request_hash,result_json) VALUES(?,?,?,?,?) ON CONFLICT(user_id,operation_id) DO UPDATE SET result_json=excluded.result_json",
  ).run(userId, operationId, threadId, hash, data ? JSON.stringify(data) : null);
}

/** 校验双版本并读回原快照，两个端的旧编辑都不能覆盖新稿。 */
export function journalState(thread: Thread, versions: Versions): { draft: JournalDraft | null; document?: JournalDocument } {
  const document = getJournalDocument(thread);
  const draft = getJournalDraft(thread);
  if ((document?.revision ?? 0) !== versions.expectedRevision ||
      (draft?.revision ?? 0) !== versions.draftRevision ||
      (draft && draft.baseRevision !== versions.expectedRevision)) {
    throw new JournalError(409, "日记或草稿已更新，请重新加载");
  }
  return { document, draft };
}

/** 在同一事务内分配递增修订号，删除草稿后继续原序列。 */
export function advanceJournalDraftRevision(thread: Thread, currentRevision: number): number {
  const db = getDb();
  const previous = db.prepare("SELECT revision FROM journal_draft_revisions WHERE user_id=? AND thread_id=?").get(thread.userId, thread.threadId);
  const revision = Math.max(currentRevision, Number(previous?.revision ?? 0)) + 1;
  db.prepare("INSERT INTO journal_draft_revisions VALUES(?,?,?) ON CONFLICT(user_id,thread_id) DO UPDATE SET revision=excluded.revision")
    .run(thread.userId, thread.threadId, revision);
  return revision;
}

/** 更换服务端草稿完整快照，调用方已在同一事务内校验版本。 */
export function putJournalDraft(thread: Thread, snapshot: JournalSnapshot, versions: Versions, modelWritten = true): JournalDraft {
  verifyJournalSources(thread, snapshot);
  const revision = advanceJournalDraftRevision(thread, versions.draftRevision);
  const draft = { ...snapshot, revision, baseRevision: versions.expectedRevision, modelWritten };
  getDb().prepare("INSERT INTO journal_drafts VALUES(?,?,?) ON CONFLICT(user_id,thread_id) DO UPDATE SET snapshot_json=excluded.snapshot_json")
    .run(thread.userId, thread.threadId, JSON.stringify(draft));
  return draft;
}

/** 业务冲突不算存储故障，避免把 409 记成写盘失败。 */
function logStorageFailure(uid: number, threadId: string, error: unknown): void {
  if (error instanceof JournalError) return;
  logEvent("error", "journal_storage_fail", { uid, threadId, error: sanitizeError(error) });
}

/** 保存用户在界面编辑的稿件版本，允许跨端和下轮聊天继续编辑。 */
export function saveJournalDraft(operation: Operation & Versions, snapshot: JournalSnapshot): { draft: JournalDraft } {
  let wrote = false;
  let created = false;
  try {
    const result = getDb().transaction(() => {
      const op = readJournalOperation(operation, { kind: "edit_draft", ...operation, snapshot });
      if (op.row?.result_json) return JSON.parse(op.row.result_json) as { draft: JournalDraft };
      const prior = getJournalDraft(operation);
      journalState(operation, operation);
      const saved = { draft: putJournalDraft(operation, snapshot, operation, false) };
      writeJournalOperation(operation, op.hash, saved);
      wrote = true;
      created = !prior;
      return saved;
    });
    if (wrote) {
      logEvent("info", created ? "journal_draft_create" : "journal_draft_update", {
        uid: operation.userId, threadId: operation.threadId, revision: result.draft.revision,
      });
    }
    return result;
  } catch (error) {
    logStorageFailure(operation.userId, operation.threadId, error);
    throw error;
  }
}

/** 原样覆盖当前日记快照，递增冲突修订号并提交回执。 */
export function publishJournalSnapshot(thread: Thread, snapshot: JournalSnapshot, document?: JournalDocument, modelWritten = false): JournalDocument {
  verifyJournalSources(thread, snapshot);
  const db = getDb();
  if (document && !canReuseJournalDocument(document) &&
      JSON.stringify(journalSnapshot(document)) === JSON.stringify(snapshot)) {
    throw new JournalError(409, "日记含已隐去的来源，请先修订正文");
  }
  if (document && JSON.stringify(journalSnapshot(document)) === JSON.stringify(snapshot)) {
    db.prepare("DELETE FROM journal_drafts WHERE user_id=? AND thread_id=?").run(thread.userId, thread.threadId);
    return document;
  }
  if (modelWritten && document?.markdown !== snapshot.markdown) recordJournalModelWrite(thread.userId);
  const updatedAt = nowIso();
  const revision = (document?.revision ?? 0) + 1;
  const id = document?.id ?? db.prepare(`INSERT INTO journal_documents
    (user_id,thread_id,revision,snapshot_json,excluded,created_at,updated_at) VALUES(?,?,?,?,0,?,?)`)
    .run(thread.userId, thread.threadId, revision, JSON.stringify(snapshot), updatedAt, updatedAt).lastInsertRowid;
  if (document) db.prepare(`UPDATE journal_documents SET revision=?,snapshot_json=?,excluded=0,updated_at=?
    WHERE id=? AND user_id=?`).run(revision, JSON.stringify(snapshot), updatedAt, id, thread.userId);
  db.prepare("DELETE FROM journal_drafts WHERE user_id=? AND thread_id=?").run(thread.userId, thread.threadId);
  return { ...snapshot, id, userId: thread.userId, threadId: thread.threadId, businessDate: thread.threadId,
    revision, createdAt: document?.createdAt ?? updatedAt, updatedAt };
}

/** 只取正文快照字段，避免文档 ID 和版本被放入下一版正文。 */
export function journalSnapshot(value: JournalSnapshot): JournalSnapshot {
  return validateJournalSnapshot({ markdown: value.markdown, title: value.title, sourceMessageIds: value.sourceMessageIds, photoRefs: value.photoRefs });
}

/** 独立保存入口直接写用户确认的内容，重放返回原回执。 */
export function saveJournalDocument(input: Operation & Versions, snapshot: JournalSnapshot, documentId?: number): JournalDocument {
  let wrote = false;
  let created = false;
  let draftDeleted = false;
  try {
    const saved = getDb().transaction(() => {
      const operation = readJournalOperation(input, { kind: "save", ...input, documentId, snapshot });
      if (operation.row?.result_json) return JSON.parse(operation.row.result_json) as JournalDocument;
      const { document, draft } = journalState(input, input);
      if (document?.id !== documentId) throw new JournalError(documentId === undefined ? 409 : 404, "日记与当前会话不匹配");
      const published = publishJournalSnapshot({ userId: input.userId, threadId: input.threadId }, snapshot, document,
        draft?.modelWritten === true && draft.markdown === snapshot.markdown);
      writeJournalOperation(input, operation.hash, published);
      wrote = true;
      created = !document;
      draftDeleted = Boolean(draft);
      return published;
    });
    if (wrote) {
      logEvent("info", created ? "journal_document_create" : "journal_document_update", {
        uid: input.userId, threadId: input.threadId, documentId: saved.id, revision: saved.revision,
      });
      if (draftDeleted) logEvent("info", "journal_draft_delete", { uid: input.userId, threadId: input.threadId });
    }
    return saved;
  } catch (error) {
    logStorageFailure(input.userId, input.threadId, error);
    throw error;
  }
}

/** 校验单次发言仅含合法文字及至多三张上传照片。 */
export function journalTurnInput(body: Record<string, unknown>, userId: number) {
  const refs = journalReferences(body.photoRefs, true);
  const content = body.content;
  if (typeof content !== "string" || content.includes("\0") || content.length > 8000 ||
      refs.length > 3 || (!content.trim() && !refs.length)) {
    throw new JournalError(400, "请输入文字或上传最多三张照片");
  }
  return { ...journalOperation(body, userId), content, photoRefs: refs };
}
