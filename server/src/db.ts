/** SQLite 数据库连接、启动建表与同步事务。 */
import fs from "fs";
import path from "path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { initializeJournalSchema } from "./journal-db";
import { initializeBillingSchema } from "./billing/schema";
import { seedTrialPackConfigIfNeeded } from "./billing/trial-packs";
import { config } from "./config";

export type UserRow = {
  id: number;
  openid: string;
  nickname: string;
  years: string;
  goal: string;
  avatar: string;
  onboarded: number;
  pen_style?: string;
  created_at: string;
  last_login_at: string;
};

class DbFacade {
  /** 绑定当前进程的本地 SQLite 连接。 */
  constructor(private readonly db: DatabaseSync) {}

  /** 同步完成整笔写入，异常时回滚。 */
  transaction<T>(write: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      if (result instanceof Promise) throw new Error("async transaction");
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** 执行数据库初始化语句。 */
  exec(sql: string): void {
    this.db.exec(sql);
  }

  /** 参数经 SQLite 绑定，变更计数保留原调用契约。 */
  prepare(sql: string) {
    const stmt = this.db.prepare(sql);
    return {
      /** 写入并返回变更数和插入 ID。 */
      run(...params: SQLInputValue[]) {
        const result = stmt.run(...params);
        return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
      },
      /** 读取首行。 */
      get(...params: SQLInputValue[]) {
        return stmt.get(...params);
      },
      /** 读取查询结果。 */
      all(...params: SQLInputValue[]) {
        return stmt.all(...params);
      },
    };
  }
}

let facade: DbFacade | null = null;
let rawDb: DatabaseSync | null = null;

/** 启用 WAL，并在同一账号库中建立业务表。 */
function openDb(): DbFacade {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = new DatabaseSync(config.dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      openid TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL DEFAULT '',
      years TEXT NOT NULL DEFAULT '',
      goal TEXT NOT NULL DEFAULT '',
      avatar TEXT NOT NULL DEFAULT '',
      onboarded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL,
      pen_style TEXT NOT NULL DEFAULT 'gentle'
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      content TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback(user_id, created_at);`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      ok INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      outcome TEXT NOT NULL DEFAULT ''
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_calls_kind ON ai_calls(kind, created_at);`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS wx_visit_daily (
      ref_date TEXT PRIMARY KEY,
      visit_uv INTEGER,
      visit_pv INTEGER,
      session_cnt INTEGER,
      fetched_at TEXT NOT NULL,
      visit_uv_new INTEGER,
      stay_time_uv REAL,
      stay_time_session REAL,
      visit_depth REAL
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS wx_cube_cache (
      cache_key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status, created_at);`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_plans (
      user_id INTEGER PRIMARY KEY,
      plan TEXT NOT NULL,
      expires_at TEXT,
      updated_at TEXT NOT NULL
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_usage (
      user_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      photos INTEGER NOT NULL DEFAULT 0,
      body_writes INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_tier_limits (
      plan TEXT PRIMARY KEY,
      photo_cap INTEGER NOT NULL,
      rewrite_cap INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const tierColumns = new Set(
    (db.prepare("PRAGMA table_info(plan_tier_limits)").all() as { name: string }[]).map((column) =>
      String(column.name)
    )
  );
  if (!tierColumns.has("talk_cap")) {
    db.exec("ALTER TABLE plan_tier_limits ADD COLUMN talk_cap INTEGER NOT NULL DEFAULT 40;");
  }
  if (!tierColumns.has("cycle_cost_cap_nanos")) {
    db.exec(
      "ALTER TABLE plan_tier_limits ADD COLUMN cycle_cost_cap_nanos INTEGER NOT NULL DEFAULT 6000000000;"
    );
  }
  const opened = new DbFacade(db);
  try {
    initializeBillingSchema(opened);
    initializeJournalSchema(opened);
  } catch (error) {
    db.close();
    throw error;
  }
  rawDb = db;
  facade = opened;
  seedTrialPackConfigIfNeeded();
  return opened;
}

/** 启动时先完成数据库初始化。 */
export async function ensureDb(): Promise<DbFacade> {
  return facade ?? openDb();
}

/** 同步取库，在应用初始化之后调用。 */
export function getDb(): DbFacade {
  if (!facade) throw new Error("db not ready; await ensureDb() first");
  return facade;
}

/** 在线热备需要原始连接；仅供备份模块与测试使用。 */
export function getRawDb(): DatabaseSync {
  if (!rawDb) throw new Error("db not ready; await ensureDb() first");
  return rawDb;
}

/** 统一保存 UTC 时间戳。 */
export function nowIso(): string {
  return new Date().toISOString();
}

/** 关闭数据库连接并释放文件句柄。 */
export function closeDb(): void {
  rawDb?.close();
  rawDb = null;
  facade = null;
}
