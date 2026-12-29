/**
 * SQLite 在线热备：Node 24 内置 node:sqlite backup API。
 * 流程：临时文件 *.tmp → 独立只读连接 PRAGMA quick_check → 原子重命名为正式备份。
 * 仅在本次备份成功后按保留天数清理旧文件，且始终至少保留最新 1 份。
 */
import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { addDaysYmd, shanghaiYmd } from "./admin-time";
import { config } from "./config";
import { getRawDb } from "./db";
import { logEvent, sanitizeError } from "./logger";

const BACKUP_NAME_RE = /^tiezi-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?\.db$/;

export type BackupResult = {
  file: string;
  path: string;
  size: number;
};

export type RunBackupOptions = {
  sourceDb?: DatabaseSync;
  backupDir?: string;
  now?: Date;
  retainDays?: number;
  verify?: (filePath: string) => boolean;
};

/** 解析北京时间 HH:MM；非法返回 null。 */
export function parseBackupHm(raw: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? "").trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

/** 距下一次北京时间 HH:MM 的毫秒；恰好等于目标时刻时排到次日。 */
export function msUntilNextShanghaiTime(raw: string, now = new Date()): number {
  const hm = parseBackupHm(raw) ?? { hour: 3, minute: 30 };
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(hm.hour)}:${pad(hm.minute)}:00`;
  const ymd = shanghaiYmd(now);
  let target = new Date(`${ymd}T${time}+08:00`);
  if (now.getTime() >= target.getTime()) {
    target = new Date(`${addDaysYmd(ymd, 1)}T${time}+08:00`);
  }
  return Math.max(0, target.getTime() - now.getTime());
}

/** 北京时间备份文件名中的时间戳：YYYYMMDD-HHMMSS。 */
export function formatBackupStamp(now = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  const iso = shifted.toISOString();
  return `${iso.slice(0, 10).replace(/-/g, "")}-${iso.slice(11, 19).replace(/:/g, "")}`;
}

/** 删除 SQLite 主文件及其 WAL/SHM 旁路文件。 */
function removeSqliteFiles(filePath: string): void {
  for (const extra of ["", "-wal", "-shm"]) {
    try {
      const target = `${filePath}${extra}`;
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      /* 占用或权限异常不掩盖原始错误 */
    }
  }
}

/** SQL 字符串字面量转义，供 VACUUM INTO 回退路径使用。 */
function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** 把在线库写入目标路径；优先 node:sqlite backup，失败时回退 VACUUM INTO。 */
async function copyDatabase(source: DatabaseSync, destPath: string): Promise<void> {
  try {
    await backup(source, destPath);
  } catch (backupError) {
    removeSqliteFiles(destPath);
    try {
      source.exec(`VACUUM INTO ${sqlString(destPath)}`);
    } catch {
      throw backupError;
    }
  }
}

/** 把备份归一为可脱离 WAL 单独恢复的 rollback journal。 */
function normalizeBackupJournal(filePath: string): void {
  const db = new DatabaseSync(filePath);
  try {
    db.exec("PRAGMA journal_mode = DELETE;");
  } finally {
    db.close();
  }
}

/** 独立只读连接校验完整性：PRAGMA quick_check 必须返回 ok。 */
export function verifyBackupFile(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    if (fs.statSync(filePath).size <= 0) return false;
    const db = new DatabaseSync(filePath, { readOnly: true });
    try {
      const rows = db.prepare("PRAGMA quick_check").all() as Record<string, unknown>[];
      return rows.length > 0 && rows.every((row) => Object.values(row)[0] === "ok");
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

export type BackupFileEntry = {
  name: string;
  path: string;
  stampMs: number;
  mtimeMs: number;
};

/** 从正式备份文件名解析北京时间戳。 */
function stampMsFromName(name: string): number | null {
  const match = BACKUP_NAME_RE.exec(name);
  if (!match) return null;
  const ms = new Date(
    `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}+08:00`
  ).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export type BackupStatusFile = {
  name: string;
  size: number;
  mtime: string;
  stamp: string;
};

export type BackupStatus = {
  enabled: boolean;
  dir: string;
  retentionDays: number;
  time: string;
  latestAt: string | null;
  latestFile: string | null;
  files: BackupStatusFile[];
};

/** 读取配置备份目录中的正式备份清单与最近一份状态。 */
export function readBackupStatus(): BackupStatus {
  const dir = config.dbBackupDir;
  const entries = listBackupFiles(dir).sort(
    (a, b) => b.stampMs - a.stampMs || b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name)
  );
  const files: BackupStatusFile[] = entries.map((entry) => {
    let size = 0;
    try {
      size = fs.statSync(entry.path).size;
    } catch {
      size = 0;
    }
    return {
      name: entry.name,
      size,
      mtime: new Date(entry.mtimeMs).toISOString(),
      stamp: new Date(entry.stampMs).toISOString(),
    };
  });
  const latest = entries[0];
  return {
    enabled: config.dbBackupEnabled,
    dir,
    retentionDays: config.dbBackupRetentionDays,
    time: config.dbBackupTime,
    latestAt: latest ? new Date(latest.mtimeMs).toISOString() : null,
    latestFile: latest ? latest.name : null,
    files,
  };
}

/** 列出目录中的正式备份文件（忽略 *.tmp 等非正式文件）。 */
export function listBackupFiles(dir: string): BackupFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries: BackupFileEntry[] = [];
  for (const name of fs.readdirSync(dir)) {
    const stampMs = stampMsFromName(name);
    if (stampMs === null) continue;
    const filePath = path.join(dir, name);
    let stat: ReturnType<typeof fs.statSync>;
    try {
      stat = fs.statSync(filePath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    entries.push({ name, path: filePath, stampMs, mtimeMs: stat.mtimeMs });
  }
  return entries;
}

/** 按保留天数清理备份；无论如何至少保留最新 1 份。 */
export function pruneBackups(dir: string, retainDays: number, now = new Date()): string[] {
  const entries = listBackupFiles(dir).sort(
    (a, b) => b.stampMs - a.stampMs || b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name)
  );
  if (entries.length <= 1) return [];
  const days = Math.max(0, Number.isFinite(retainDays) ? retainDays : 0);
  const cutoffMs = now.getTime() - days * 86_400_000;
  const removed: string[] = [];
  for (let i = 1; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.stampMs >= cutoffMs) continue;
    try {
      fs.unlinkSync(entry.path);
      removed.push(entry.name);
    } catch {
      /* 占用或权限异常留给下次清理 */
    }
  }
  return removed;
}

/** 选择本次备份的正式文件名，避免覆盖已有文件。 */
function nextBackupPath(dir: string, now: Date): string {
  const base = `tiezi-${formatBackupStamp(now)}`;
  let finalPath = path.join(dir, `${base}.db`);
  let suffix = 1;
  while (fs.existsSync(finalPath)) {
    finalPath = path.join(dir, `${base}-${suffix}.db`);
    suffix += 1;
  }
  return finalPath;
}

/** 执行一次在线热备；失败清理临时文件并记录日志后抛出。 */
export async function runDatabaseBackup(options: RunBackupOptions = {}): Promise<BackupResult> {
  const now = options.now ?? new Date();
  const dir = options.backupDir ?? config.dbBackupDir;
  const retainDays = options.retainDays ?? config.dbBackupRetentionDays;
  const source = options.sourceDb ?? getRawDb();
  const verify = options.verify ?? verifyBackupFile;
  fs.mkdirSync(dir, { recursive: true });
  const finalPath = nextBackupPath(dir, now);
  const tmpPath = `${finalPath}.tmp`;
  try {
    await copyDatabase(source, tmpPath);
    normalizeBackupJournal(tmpPath);
    if (!verify(tmpPath)) {
      throw new Error("backup integrity check failed");
    }
    fs.renameSync(tmpPath, finalPath);
    const size = fs.statSync(finalPath).size;
    try {
      pruneBackups(dir, retainDays, now);
    } catch (error) {
      logEvent("warn", "db_backup_prune_fail", { error: sanitizeError(error) });
    }
    return { file: path.basename(finalPath), path: finalPath, size };
  } catch (error) {
    removeSqliteFiles(tmpPath);
    logEvent("error", "db_backup_fail", { error: sanitizeError(error) });
    throw error;
  }
}

export type BackupSchedulerOptions = {
  enabled?: boolean;
  time?: () => string;
  now?: () => Date;
  run?: () => Promise<unknown>;
};

let schedulerTimer: ReturnType<typeof setTimeout> | null = null;
let schedulerGeneration = 0;
let schedulerRunning = false;

/** 启动每日北京时间的自动备份调度器；返回停止函数。 */
export function startBackupScheduler(options: BackupSchedulerOptions = {}): () => void {
  stopBackupScheduler();
  const enabled = options.enabled ?? config.dbBackupEnabled;
  const generation = ++schedulerGeneration;
  if (!enabled) {
    return () => {
      if (generation === schedulerGeneration) stopBackupScheduler();
    };
  }
  const scheduleNext = (): void => {
    if (generation !== schedulerGeneration) return;
    const time = options.time?.() ?? config.dbBackupTime;
    const now = options.now?.() ?? new Date();
    const delay = msUntilNextShanghaiTime(time, now);
    schedulerTimer = setTimeout(() => {
      schedulerTimer = null;
      if (generation !== schedulerGeneration) return;
      if (schedulerRunning) {
        scheduleNext();
        return;
      }
      schedulerRunning = true;
      const run = options.run ?? (() => runDatabaseBackup());
      Promise.resolve()
        .then(run)
        .catch((error) => {
          logEvent("error", "db_backup_fail", { error: sanitizeError(error) });
        })
        .finally(() => {
          schedulerRunning = false;
          if (generation === schedulerGeneration) scheduleNext();
        });
    }, delay);
    const timer = schedulerTimer as ReturnType<typeof setTimeout> & { unref?: () => void };
    timer.unref?.();
  };
  scheduleNext();
  return () => {
    if (generation === schedulerGeneration) stopBackupScheduler();
  };
}

/** 优雅停机时清理备份定时器。 */
export function stopBackupScheduler(): void {
  schedulerGeneration += 1;
  if (schedulerTimer) {
    clearTimeout(schedulerTimer);
    schedulerTimer = null;
  }
  schedulerRunning = false;
}
