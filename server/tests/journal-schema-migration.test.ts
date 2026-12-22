/** 启动 schema 仅迁移当前日记快照，保留聊天、媒体和账号数据。 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { initializeJournalSchema } from "../src/journal-db";

/** 为独立临时 SQLite 连接提供 schema 初始化所需的同步 API。 */
function schemaDatabase() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  let rejectCommit = false;
  return {
    raw,
    rejectCommit() { rejectCommit = true; },
    exec(sql: string) { raw.exec(sql); },
    prepare(sql: string) {
      const statement = raw.prepare(sql);
      return {
        run(...values: (string | number | Uint8Array | null)[]) {
          const result = statement.run(...values);
          return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
        },
        get(...values: (string | number | Uint8Array | null)[]) { return statement.get(...values); },
        all(...values: (string | number | Uint8Array | null)[]) { return statement.all(...values); },
      };
    },
    transaction<T>(operation: () => T): T {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const result = operation();
        if (rejectCommit) throw new Error("injected migration error");
        raw.exec("COMMIT");
        return result;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

/** Create a legacy database and verify initialization migrates only the selected current snapshot. */
test("startup migration keeps each current snapshot and preserves chat and media", () => {
  const database = schemaDatabase();
  try {
    database.exec(`
      CREATE TABLE users(id INTEGER PRIMARY KEY, openid TEXT NOT NULL UNIQUE);
      INSERT INTO users VALUES(1,'migration-user');
      CREATE TABLE journal_documents(
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), thread_id TEXT NOT NULL,
        revision INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(user_id,thread_id)
      );
      INSERT INTO journal_documents VALUES(3,1,'2026-12-17',2,'created');
      CREATE TABLE journal_versions(
        document_id INTEGER NOT NULL REFERENCES journal_documents(id), revision INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL, updated_at TEXT NOT NULL, excluded INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(document_id,revision)
      );
      INSERT INTO journal_versions VALUES(3,1,'{"markdown":"old body","sourceMessageIds":[],"photoRefs":[]}','old',0);
      INSERT INTO journal_versions VALUES(3,2,'{"markdown":"current body","sourceMessageIds":["1"],"photoRefs":[]}','current',0);
      CREATE TABLE chat_messages(
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), thread_id TEXT NOT NULL,
        operation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, photo_refs_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      INSERT INTO chat_messages VALUES(1,1,'2026-12-17','chat-op','user','original chat','[]','chat-created');
      CREATE TABLE journal_media(
        ref TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),thread_id TEXT,jpeg BLOB NOT NULL,created_at TEXT NOT NULL
      );
      INSERT INTO journal_media VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1,'2026-12-17',X'01','media-created');
    `);

    initializeJournalSchema(database);

    assert.deepEqual({ ...database.prepare("SELECT snapshot_json,revision,updated_at FROM journal_documents WHERE id=3").get() }, {
      snapshot_json: '{"markdown":"current body","sourceMessageIds":["1"],"photoRefs":[]}', revision: 2, updated_at: "current",
    });
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='journal_versions'").get()?.count, 0);
    assert.equal(database.prepare("SELECT content FROM chat_messages WHERE id=1").get()?.content, "original chat");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM journal_media WHERE user_id=1").get()?.count, 1);
    assert.equal(database.prepare("SELECT openid FROM users WHERE id=1").get()?.openid, "migration-user");
  } finally {
    database.raw.close();
  }
});

/** A failed migration transaction rolls back before replacing the old document table. */
test("startup migration leaves the legacy document intact when the snapshot copy fails", () => {
  const database = schemaDatabase();
  try {
    database.exec(`
      CREATE TABLE users(id INTEGER PRIMARY KEY, openid TEXT NOT NULL UNIQUE);
      INSERT INTO users VALUES(1,'migration-user');
      CREATE TABLE journal_documents(id INTEGER PRIMARY KEY,user_id INTEGER,thread_id TEXT,revision INTEGER,created_at TEXT);
      INSERT INTO journal_documents VALUES(4,1,'2026-12-17',1,'created');
      CREATE TABLE journal_versions(document_id INTEGER,revision INTEGER,snapshot_json TEXT,updated_at TEXT,excluded INTEGER DEFAULT 0);
      INSERT INTO journal_versions VALUES(4,1,'{"markdown":"kept","sourceMessageIds":[],"photoRefs":[]}','updated',0);
    `);

    database.rejectCommit();
    assert.throws(() => initializeJournalSchema(database), /injected migration error/);
    assert.equal(database.prepare("SELECT revision FROM journal_documents WHERE id=4").get()?.revision, 1);
    assert.equal(database.prepare("SELECT snapshot_json FROM journal_versions WHERE document_id=4").get()?.snapshot_json,
      '{"markdown":"kept","sourceMessageIds":[],"photoRefs":[]}');
  } finally {
    database.raw.close();
  }
});
