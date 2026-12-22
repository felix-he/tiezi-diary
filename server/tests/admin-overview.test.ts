process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { addDaysYmd, shanghaiStartIso, shanghaiYmd } from "../src/admin-time";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb, nowIso } from "../src/db";
import request from "./request";
import { seedJournal } from "./seed-journal";

const TOKEN = "test-admin-token";

test("overview cards aggregate entries and read wx cache", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM ai_calls;");
  getDb().exec("DELETE FROM wx_visit_daily;");
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  await request(app).post("/api/auth/login").send({ code: "ov-user" });
  const uid = Number((getDb().prepare("SELECT id FROM users LIMIT 1").get() as { id: number }).id);
  const today = shanghaiYmd();
  seedJournal(uid, today, "# 今日练了");
  const yesterday = addDaysYmd(today, -1);
  getDb()
    .prepare(
      `INSERT INTO wx_visit_daily (ref_date, visit_uv, visit_pv, session_cnt, visit_uv_new, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(yesterday, 17, 20, 9, 3, nowIso());

  const res = await request(app).get("/api/admin/overview?range=7").auth(TOKEN);
  assert.equal(res.status, 200);
  assert.equal(res.body.cards.userCount, 1);
  assert.equal(res.body.cards.entryCount, 1);
  assert.equal(res.body.cards.todayEntries, 1);
  assert.equal(res.body.cards.pendingFeedback, 0);
  assert.equal(res.body.cards.dau.value, 17);
  assert.equal(res.body.cards.dau.date, yesterday);
  assert.equal(res.body.trend.entries.length, 7);
  assert.equal(res.body.trend.dau.length, 7);
  const todayPoint = res.body.trend.entries.find((p: { date: string }) => p.date === today);
  assert.equal(todayPoint.count, 1);
  closeDb();
});

test("admin filters by diary business date", async () => {
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  await request(app).post("/api/auth/login").send({ code: "ov-tz" });
  const uid = Number((getDb().prepare("SELECT id FROM users LIMIT 1").get() as { id: number }).id);
  seedJournal(uid, "2026-11-21");
  const res = await request(app).get("/api/admin/entries?limit=5").auth(TOKEN);
  assert.equal(res.body.items[0].date, "2026-11-21");
  const dayStart = shanghaiStartIso("2026-11-21");
  const dayEnd = shanghaiStartIso("2026-11-22");
  const filtered = await request(app).get("/api/admin/entries?date=2026-11-21").auth(TOKEN);
  assert.equal(filtered.body.total, 1);
  const miss = await request(app).get("/api/admin/entries?date=2026-11-20").auth(TOKEN);
  assert.equal(miss.body.total, 0);
  assert.ok(dayStart && dayEnd);
  closeDb();
});
