process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import request from "./request";

async function loginToken(app: Awaited<ReturnType<typeof createApp>>, code: string) {
  const login = await request(app).post("/api/auth/login").send({ code });
  assert.equal(login.status, 200);
  return login.body.token as string;
}

test("POST /api/feedback requires auth", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const res = await request(app).post("/api/feedback").send({ type: "bug", content: "x" });
  assert.equal(res.status, 401);
  closeDb();
});

test("POST /api/feedback validates type and content", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const token = await loginToken(app, "feedback-validate");

  const badType = await request(app)
    .post("/api/feedback")
    .auth(token)
    .send({ type: "spam", content: "hello" });
  assert.equal(badType.status, 400);

  const empty = await request(app)
    .post("/api/feedback")
    .auth(token)
    .send({ type: "bug", content: "   " });
  assert.equal(empty.status, 400);

  const tooLong = await request(app)
    .post("/api/feedback")
    .auth(token)
    .send({ type: "bug", content: "字".repeat(501) });
  assert.equal(tooLong.status, 400);
  closeDb();
});

test("POST /api/feedback stores row with user_id", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const token = await loginToken(app, "feedback-ok");
  const profile = await request(app).get("/api/user/profile").auth(token);
  assert.equal(profile.status, 200);
  const uid = Number(profile.body.uid);

  const created = await request(app)
    .post("/api/feedback")
    .auth(token)
    .send({ type: "feature", content: "想加日历筛选", contact: "wx_abc" });
  assert.equal(created.status, 201);
  assert.equal(created.body.ok, true);
  assert.ok(created.body.id);

  const row = getDb()
    .prepare("SELECT * FROM feedback WHERE id = ?")
    .get(created.body.id) as {
    user_id: number;
    type: string;
    content: string;
    contact: string;
    created_at: string;
  };
  assert.equal(row.user_id, uid);
  assert.equal(row.type, "feature");
  assert.equal(row.content, "想加日历筛选");
  assert.equal(row.contact, "wx_abc");
  assert.ok(row.created_at);

  const noContact = await request(app)
    .post("/api/feedback")
    .auth(token)
    .send({ type: "other", content: "随便说一句" });
  assert.equal(noContact.status, 201);
  const emptyContact = getDb()
    .prepare("SELECT contact FROM feedback WHERE id = ?")
    .get(noContact.body.id) as { contact: string };
  assert.equal(emptyContact.contact, "");
  closeDb();
});
