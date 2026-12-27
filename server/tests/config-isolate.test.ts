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

test("npm test / node:test does not write cwd server/logs", () => {
  const logs = path.normalize(config.logDir);
  const repoLogs = path.normalize(path.resolve(process.cwd(), "logs"));
  assert.notStrictEqual(logs, repoLogs);
  assert.ok(logs.includes("tiezi-test-"), `expected temp logDir, got ${logs}`);
});
