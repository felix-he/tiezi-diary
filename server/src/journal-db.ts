/** 聊天、草稿、当前日记快照与私有媒体使用账号库的同一事务。 */
import type { getDb } from "./db";
import { initializeJournalMemory } from "./journal-memory";

/** 初始化日记聊天、草稿和当前快照表。 */
export function initializeJournalSchema(db: Pick<ReturnType<typeof getDb>, "exec" | "prepare" | "transaction">): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS journal_media (
      ref TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_id TEXT,
      jpeg BLOB NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_id TEXT NOT NULL,
      operation_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      photo_refs_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, operation_id, role)
    );
    CREATE INDEX IF NOT EXISTS idx_chat_messages_thread
      ON chat_messages(user_id, thread_id, id);
    CREATE TABLE IF NOT EXISTS journal_drafts (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_id TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      PRIMARY KEY (user_id, thread_id)
    );
    CREATE TABLE IF NOT EXISTS journal_draft_revisions (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      PRIMARY KEY (user_id, thread_id)
    );
    CREATE TABLE IF NOT EXISTS journal_operations (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      operation_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      result_json TEXT,
      PRIMARY KEY (user_id, operation_id)
    );
    CREATE INDEX IF NOT EXISTS idx_journal_operations_thread ON journal_operations(user_id, thread_id);
    CREATE INDEX IF NOT EXISTS idx_journal_media_pending ON journal_media(user_id, created_at) WHERE thread_id IS NULL;
  `);
  migrateJournalDocuments(db);
  initializeJournalMemory(db);
}

/** 把开发阶段的日记版本表迁为每篇一份当前快照，其他聊天数据保持原位。 */
function migrateJournalDocuments(db: Pick<ReturnType<typeof getDb>, "exec" | "prepare" | "transaction">): void {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('journal_documents','journal_versions')")
    .all().map((row) => String(row.name));
  if (!tables.includes("journal_documents")) {
    createJournalDocumentsTable(db);
    return;
  }

  const columns = db.prepare("PRAGMA table_info(journal_documents)").all().map((column) => String(column.name));
  if (columns.includes("snapshot_json")) {
    if (tables.includes("journal_versions")) db.exec("DROP TABLE journal_versions");
    return;
  }
  if (!columns.includes("revision") || !tables.includes("journal_versions")) {
    throw new Error("journal_documents schema is incomplete");
  }

  db.transaction(() => {
    db.exec(`CREATE TABLE journal_documents_current (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      excluded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, thread_id)
    )`);
    db.exec(`INSERT INTO journal_documents_current
      (id,user_id,thread_id,revision,snapshot_json,excluded,created_at,updated_at)
      SELECT d.id,d.user_id,d.thread_id,d.revision,v.snapshot_json,v.excluded,d.created_at,v.updated_at
        FROM journal_documents d JOIN journal_versions v ON v.document_id=d.id AND v.revision=(
          SELECT COALESCE((SELECT exact.revision FROM journal_versions exact
            WHERE exact.document_id=d.id AND exact.revision=d.revision),
            (SELECT latest.revision FROM journal_versions latest WHERE latest.document_id=d.id ORDER BY latest.revision DESC LIMIT 1))
        )`);
    db.exec("DROP TABLE journal_versions");
    db.exec("DROP TABLE journal_documents");
    db.exec("ALTER TABLE journal_documents_current RENAME TO journal_documents");
  });
}

/** 新库直接创建当前快照表。 */
function createJournalDocumentsTable(db: Pick<ReturnType<typeof getDb>, "exec">): void {
  db.exec(`CREATE TABLE journal_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    thread_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL,
    excluded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, thread_id)
  )`);
}
