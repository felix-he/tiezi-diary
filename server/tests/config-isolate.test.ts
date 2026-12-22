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
