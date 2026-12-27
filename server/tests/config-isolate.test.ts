import assert from "assert";
import path from "path";
import test from "node:test";
import { config } from "../src/config";

test("npm test / node:test does not use cwd data/tiezi.db", () => {
  const db = path.normalize(config.dbPath);
  const prodDb = path.normalize(path.resolve(process.cwd(), "data", "tiezi.db"));
  assert.notStrictEqual(db, prodDb);
  assert.ok(db.includes("tiezi-test-"), `expected temp dbPath, got ${db}`);
});

test("log retain and size cap ignore zero or negative env", () => {
  const previousRetain = process.env.LOG_RETAIN_DAYS;
  const previousCap = process.env.LOG_SIZE_CAP_MIB;
  process.env.LOG_RETAIN_DAYS = "0";
  process.env.LOG_SIZE_CAP_MIB = "-1";
  assert.equal(config.logRetainDays, 7);
  assert.equal(config.logSizeCapMiB, 512);
  if (previousRetain === undefined) delete process.env.LOG_RETAIN_DAYS;
  else process.env.LOG_RETAIN_DAYS = previousRetain;
  if (previousCap === undefined) delete process.env.LOG_SIZE_CAP_MIB;
  else process.env.LOG_SIZE_CAP_MIB = previousCap;
});

test("npm test / node:test does not write cwd server/logs", () => {
  const logs = path.normalize(config.logDir);
  const repoLogs = path.normalize(path.resolve(process.cwd(), "logs"));
  assert.notStrictEqual(logs, repoLogs);
  assert.ok(logs.includes("tiezi-test-"), `expected temp logDir, got ${logs}`);
});
