/** 体验包、活动模板与 AI 费用账本的表结构；与业务共用同一 SQLite。 */
import type { getDb } from "../db";

type Db = Pick<ReturnType<typeof getDb>, "exec" | "prepare" | "transaction">;

/** 已有库启动时补齐缺失列。 */
function columnNames(db: Db, table: string): Set<string> {
  return new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) =>
      String(column.name)
    )
  );
}

/** 表已存在且缺列时 ALTER 追加；CREATE TABLE IF NOT EXISTS 不会给旧库加列。 */
function addMissingColumn(db: Db, table: string, column: string, ddl: string): void {
  const columns = columnNames(db, table);
  if (columns.size > 0 && !columns.has(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl};`);
  }
}

/** 创建计费相关表，并对已有库做启动 ALTER。 */
export function initializeBillingSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS trial_pack_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      auto_grant_new_user INTEGER NOT NULL DEFAULT 1,
      valid_days INTEGER NOT NULL DEFAULT 7,
      photo_quota INTEGER NOT NULL DEFAULT 15,
      talk_quota INTEGER NOT NULL DEFAULT 15,
      cost_cap_nanos INTEGER NOT NULL DEFAULT 500000000,
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trial_pack_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      valid_days INTEGER NOT NULL,
      photo_quota INTEGER NOT NULL,
      talk_quota INTEGER NOT NULL,
      cost_cap_nanos INTEGER NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trial_packs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source TEXT NOT NULL DEFAULT 'manual',
      note TEXT NOT NULL DEFAULT '',
      valid_days INTEGER NOT NULL,
      photo_quota INTEGER NOT NULL,
      talk_quota INTEGER NOT NULL,
      cost_cap_nanos INTEGER NOT NULL,
      photos_used INTEGER NOT NULL DEFAULT 0,
      talks_used INTEGER NOT NULL DEFAULT 0,
      cost_used_nanos INTEGER NOT NULL DEFAULT 0,
      granted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      template_id INTEGER,
      template_name TEXT,
      revoked_at TEXT,
      revoked_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_trial_packs_user_expiry
      ON trial_packs(user_id, expires_at, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_trial_packs_auto_once
      ON trial_packs(user_id) WHERE source = 'default_new_user';
    CREATE TABLE IF NOT EXISTS ai_turn_charges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      operation_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      day TEXT NOT NULL,
      model TEXT NOT NULL,
      plan TEXT NOT NULL,
      trial_pack_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled')),
      reserved_nanos INTEGER NOT NULL,
      charged_nanos INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      cached_input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      image_count INTEGER NOT NULL DEFAULT 0,
      outcome TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      settled_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_turn_charges_pending_user
      ON ai_turn_charges(user_id) WHERE status = 'pending';
    CREATE INDEX IF NOT EXISTS idx_ai_turn_charges_user_day
      ON ai_turn_charges(user_id, day);
    CREATE INDEX IF NOT EXISTS idx_ai_turn_charges_user_created
      ON ai_turn_charges(user_id, created_at);
  `);
  addMissingColumn(db, "ai_turn_charges", "image_count", "image_count INTEGER NOT NULL DEFAULT 0");
  addMissingColumn(db, "trial_pack_config", "note", "note TEXT NOT NULL DEFAULT ''");
  addMissingColumn(db, "trial_pack_templates", "enabled", "enabled INTEGER NOT NULL DEFAULT 1");
  addMissingColumn(db, "trial_packs", "template_id", "template_id INTEGER");
  addMissingColumn(db, "trial_packs", "template_name", "template_name TEXT");
  addMissingColumn(db, "trial_packs", "revoked_at", "revoked_at TEXT");
  addMissingColumn(db, "trial_packs", "revoked_reason", "revoked_reason TEXT");
}
