process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import { addDaysYmd, shanghaiYmd } from "../src/admin-time";
import request from "./request";
import { seedJournal } from "./seed-journal";

const TOKEN = "test-admin-token";

const TODAY = shanghaiYmd();
const RECENT_DATE = addDaysYmd(TODAY, -1);

test("admin users list masks openid and aggregates cards", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const a = await request(app).post("/api/auth/login").send({ code: "list-a" });
  const b = await request(app).post("/api/auth/login").send({ code: "list-b" });
  const openidA = a.body.openid as string;
  const uidA = Number((getDb().prepare("SELECT id FROM users WHERE openid = ?").get(openidA) as { id: number }).id);
  const uidB = Number(
    (getDb().prepare("SELECT id FROM users WHERE openid = ?").get(b.body.openid as string) as { id: number }).id
  );
  getDb().prepare("UPDATE users SET pen_style = 'sharp', onboarded = 1 WHERE id = ?").run(uidA);
  seedJournal(uidA, RECENT_DATE);
  seedJournal(uidB, RECENT_DATE);

  const users = await request(app).get("/api/admin/users").auth(TOKEN);
  assert.equal(users.status, 200);
  assert.equal(users.body.cards.total, 2);
  assert.equal(users.body.cards.active30, 2);
  const rowA = users.body.items.find((it: { id: number }) => it.id === uidA);
  assert.ok(rowA);
  assert.equal(rowA.penStyle, "毒舌教练");
  assert.equal(rowA.onboarded, 1);
  assert.equal(rowA.lastEntryDate, RECENT_DATE);
  const blob = JSON.stringify(users.body);
  assert.equal(blob.includes(openidA), false);
  assert.match(users.body.items[0].openidMasked, /\*\*\*\*/);

  const paged = await request(app).get("/api/admin/users?limit=1&offset=1").auth(TOKEN);
  assert.equal(paged.status, 200);
  assert.equal(paged.body.total, 2);
  assert.equal(paged.body.items.length, 1);
  assert.notEqual(paged.body.items[0].id, users.body.items[0].id);

  closeDb();
});
