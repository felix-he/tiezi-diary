process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { addDaysYmd, shanghaiStartIso, shanghaiYmd } from "../src/admin-time";
import { recordAiCall, summarizeAiCalls } from "../src/ai-metrics";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import request from "./request";

const TOKEN = "test-admin-token";

test("ai stats from ai_calls table with range and kinds", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM ai_calls;");
  recordAiCall("page_text", true);
  recordAiCall("page_text", false);
  recordAiCall("talk", "ok");
  recordAiCall("talk", "timeout");
  recordAiCall("talk", "fail");

  const local = summarizeAiCalls("all");
  assert.equal(local.pageText.total, 2);
  assert.equal(local.pageText.fail, 1);
  assert.equal(local.talk.total, 3);
  assert.equal(local.talk.fail, 2);
  assert.equal(local.talk.timeout, 1);

  const today = shanghaiYmd();
  const old = addDaysYmd(today, -40);
  getDb()
    .prepare("INSERT INTO ai_calls (kind, ok, outcome, created_at) VALUES ('talk', 0, 'fail', ?)")
    .run(shanghaiStartIso(old));

  const seven = summarizeAiCalls("7");
  assert.equal(seven.talk.total, 3);

  const app = await createApp();
  const res = await request(app).get("/api/admin/ai?range=all").auth(TOKEN);
  assert.equal(res.status, 200);
  assert.equal(res.body.pageText.total, 2);
  assert.equal(res.body.talk.timeout, 1);
  closeDb();
});
