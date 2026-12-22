/** 管理后台列表、详情和附件均来自账户的当前正式日记。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, getDb } from "../src/db";
import request from "./request";
import { seedJournal } from "./seed-journal";

const TOKEN = "test-admin-token";
process.env.MOCK_WX = "1";
process.env.ADMIN_TOKEN = TOKEN;

test("admin lists current Markdown, masks openid and protects attachments", async () => {
  const app = await createApp();
  try {
    getDb().exec("DELETE FROM users");
    const a = await request(app).post("/api/auth/login").send({ code: "ae-user-a" });
    const b = await request(app).post("/api/auth/login").send({ code: "ae-user-b" });
    const text = "# 深蹲\n\n今天深蹲 4 组。";
    const doc = seedJournal(a.body.uid, "2026-11-20", text, true);
    seedJournal(b.body.uid, "2026-11-18", "# 卧推");
    assert.equal((await request(app).get("/api/admin/entries")).status, 401);
    const first = await request(app).get("/api/admin/entries?limit=1&offset=0").auth(TOKEN);
    const second = await request(app).get("/api/admin/entries?limit=1&offset=1").auth(TOKEN);
    const row = first.body.items[0];
    assert.equal(first.status, 200);
    assert.equal(first.body.total, 2);
    assert.equal(first.body.cards.photoRate, 0.5);
    assert.equal(row.title, "深蹲");
    assert.equal(row.photoCount, 1);
    assert.equal(row.wordCount, Array.from(text).length);
    assert.equal(second.body.items[0].date, "2026-11-18");
    assert.equal(JSON.stringify(first.body).includes(a.body.openid), false);
    assert.match(row.openidMasked, /\*\*\*\*/);
    const detail = await request(app).get(`/api/admin/entries/${doc.id}`).auth(TOKEN);
    assert.equal(detail.body.markdown, text);
    assert.deepEqual(detail.body.photoRefs, doc.photoRefs);
    const photo = `/api/admin/entries/${doc.id}/media/${doc.photoRefs[0]}`;
    assert.equal((await request(app).get(photo)).status, 401);
    assert.equal((await request(app).get(photo).auth(TOKEN)).status, 200);
  } finally {
    closeDb();
  }
});
