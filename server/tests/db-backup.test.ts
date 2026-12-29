/** SQLite 在线热备、完整性校验、原子重命名、14 天保留与测试隔离。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  formatBackupStamp,
  listBackupFiles,
  msUntilNextShanghaiTime,
  parseBackupHm,
  pruneBackups,
  runDatabaseBackup,
  stopBackupScheduler,
  startBackupScheduler,
  verifyBackupFile,
} from "../src/backup";
import { config } from "../src/config";

/** 在系统临时目录创建独立工作目录。 */
function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** 打开一个带样例行的源库，供在线热备使用。 */
function openSourceDb(filePath: string): DatabaseSync {
  const db = new DatabaseSync(filePath);
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);");
  db.prepare("INSERT INTO items (name) VALUES (?)").run("squat");
  return db;
}

test("npm test isolates backup dir and disables scheduled backup", () => {
  const backupDir = path.normalize(config.dbBackupDir);
  const repoBackups = path.normalize(path.resolve(process.cwd(), "backups"));
  const dataBackups = path.normalize(path.resolve(process.cwd(), "data", "backups"));
  assert.equal(config.dbBackupEnabled, false);
  assert.notStrictEqual(backupDir, repoBackups);
  assert.notStrictEqual(backupDir, dataBackups);
  assert.ok(backupDir.includes("tiezi-test-"), `expected temp backup dir, got ${backupDir}`);
  assert.equal(config.dbBackupTime, "03:30");
  assert.equal(config.dbBackupRetentionDays, 14);
});

test("online backup produces a usable database, passes quick_check, and atomically renames", async () => {
  const work = tempDir("tiezi-backup-hot-");
  const sourcePath = path.join(work, "source.db");
  const backupDir = path.join(work, "backups");
  const source = openSourceDb(sourcePath);
  try {
    const now = new Date("2025-02-03T04:05:06Z");
    const result = await runDatabaseBackup({
      sourceDb: source,
      backupDir,
      now,
    });
    assert.equal(result.file, "tiezi-20250203-120506.db");
    assert.match(result.file, /^tiezi-\d{8}-\d{6}\.db$/);
    assert.ok(result.size > 0);
    assert.equal(fs.existsSync(`${result.path}.tmp`), false);
    assert.equal(fs.readdirSync(backupDir).some((name) => name.endsWith(".tmp")), false);
    assert.equal(fs.existsSync(result.path), true);
    assert.equal(verifyBackupFile(result.path), true);

    const backupDb = new DatabaseSync(result.path, { readOnly: true });
    try {
      const row = backupDb.prepare("SELECT name FROM items WHERE id = 1").get() as { name?: string } | undefined;
      assert.equal(row?.name, "squat");
      const check = backupDb.prepare("PRAGMA quick_check").get() as Record<string, unknown>;
      assert.equal(Object.values(check)[0], "ok");
    } finally {
      backupDb.close();
    }
  } finally {
    source.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("integrity verification rejects corrupt files and failed backup cleans temp file atomically", async () => {
  const work = tempDir("tiezi-backup-invalid-");
  const sourcePath = path.join(work, "source.db");
  const backupDir = path.join(work, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stale = path.join(backupDir, "tiezi-20200101-000000.db");
  fs.writeFileSync(stale, "keep-until-success");
  const source = openSourceDb(sourcePath);
  try {
    const corrupt = path.join(work, "corrupt.db");
    fs.writeFileSync(corrupt, "not a sqlite database");
    assert.equal(verifyBackupFile(corrupt), false);
    assert.equal(verifyBackupFile(path.join(work, "missing.db")), false);

    await assert.rejects(
      () => runDatabaseBackup({
        sourceDb: source,
        backupDir,
        now: new Date("2025-02-03T04:05:06Z"),
        verify: () => false,
      }),
      /integrity check failed/
    );
    assert.equal(fs.existsSync(stale), true);
    assert.equal(listBackupFiles(backupDir).map((entry) => entry.name).includes("tiezi-20250203-120506.db"), false);
    assert.equal(fs.readdirSync(backupDir).some((name) => name.endsWith(".tmp")), false);
  } finally {
    source.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("HH:MM schedule calculation supports minute offsets and next-day rollover", () => {
  assert.deepEqual(parseBackupHm("03:30"), { hour: 3, minute: 30 });
  assert.deepEqual(parseBackupHm("23:59"), { hour: 23, minute: 59 });
  assert.equal(parseBackupHm("24:00"), null);
  assert.equal(parseBackupHm("03:7"), null);
  assert.equal(parseBackupHm("abc"), null);
  assert.equal(msUntilNextShanghaiTime("03:30", new Date("2025-01-01T00:00:00Z")), 19.5 * 3_600_000);
  assert.equal(msUntilNextShanghaiTime("03:45", new Date("2025-01-01T19:00:00Z")), 45 * 60_000);
  assert.equal(msUntilNextShanghaiTime("03:45", new Date("2025-01-01T19:45:00Z")), 24 * 3_600_000);
  assert.equal(msUntilNextShanghaiTime("99:99", new Date("2025-01-01T19:00:00Z")), 30 * 60_000);
  assert.match(formatBackupStamp(new Date("2025-02-03T04:05:06Z")), /^20250203-120506$/);
});

test("retention prunes backups older than 14 days but always keeps at least latest one", () => {
  const dir = tempDir("tiezi-backup-retain-");
  try {
    for (const name of [
      "tiezi-20240101-000000.db",
      "tiezi-20240102-000000.db",
      "tiezi-20250110-000000.db",
      "tiezi-20250115-000000.db",
      "tiezi-20250116-000000.db.tmp",
    ]) {
      fs.writeFileSync(path.join(dir, name), "dummy");
    }
    const removed = pruneBackups(dir, 14, new Date("2025-01-15T12:00:00+08:00"));
    const names = fs.readdirSync(dir).sort();
    assert.deepEqual(removed.sort(), ["tiezi-20240101-000000.db", "tiezi-20240102-000000.db"]);
    assert.equal(names.includes("tiezi-20240101-000000.db"), false);
    assert.equal(names.includes("tiezi-20240102-000000.db"), false);
    assert.equal(names.includes("tiezi-20250110-000000.db"), true);
    assert.equal(names.includes("tiezi-20250115-000000.db"), true);
    assert.equal(names.includes("tiezi-20250116-000000.db.tmp"), true);

    const oldDir = tempDir("tiezi-backup-keep-one-");
    try {
      fs.writeFileSync(path.join(oldDir, "tiezi-20200101-000000.db"), "old");
      fs.writeFileSync(path.join(oldDir, "tiezi-20200102-000000.db"), "newer");
      const removedOld = pruneBackups(oldDir, 14, new Date("2025-01-15T12:00:00+08:00"));
      assert.deepEqual(removedOld, ["tiezi-20200101-000000.db"]);
      assert.deepEqual(fs.readdirSync(oldDir), ["tiezi-20200102-000000.db"]);

      const singleDir = tempDir("tiezi-backup-single-");
      try {
        fs.writeFileSync(path.join(singleDir, "tiezi-20200101-000000.db"), "only");
        pruneBackups(singleDir, 14, new Date("2025-01-15T12:00:00+08:00"));
        assert.deepEqual(fs.readdirSync(singleDir), ["tiezi-20200101-000000.db"]);
      } finally {
        fs.rmSync(singleDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(oldDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("successful backup prunes expired files after the new file is in place", async () => {
  const work = tempDir("tiezi-backup-prune-");
  const sourcePath = path.join(work, "source.db");
  const backupDir = path.join(work, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(path.join(backupDir, "tiezi-20200101-000000.db"), "expired");
  const source = openSourceDb(sourcePath);
  try {
    const result = await runDatabaseBackup({
      sourceDb: source,
      backupDir,
      now: new Date("2025-02-03T04:05:06Z"),
      retainDays: 14,
    });
    const names = fs.readdirSync(backupDir);
    assert.equal(names.includes(result.file), true);
    assert.equal(names.includes("tiezi-20200101-000000.db"), false);
    assert.equal(verifyBackupFile(result.path), true);
  } finally {
    source.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("disabled scheduler can be started and cleared", () => {
  const stop = startBackupScheduler({ enabled: false });
  stop();
  stopBackupScheduler();
});
