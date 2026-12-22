process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import request from "./request";

const TOKEN = "test-admin-token";

test("admin feedback list filter and status persist", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const login = await request(app).post("/api/auth/login").send({ code: "fb-admin" });
  const userToken = login.body.token as string;
  const created = await request(app)
    .post("/api/feedback")
    .auth(userToken)
    .send({ type: "bug", content: "日历点不动", contact: "wx_test" });
  assert.equal(created.status, 201);
  const id = created.body.id;

  const listed = await request(app).get("/api/admin/feedback").auth(TOKEN);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.total, 1);
  assert.equal(listed.body.items[0].status, "pending");
  assert.equal(listed.body.items[0].content, "日历点不动");
  assert.match(String(listed.body.items[0].openidMasked), /\*\*\*\*/);
  assert.equal(JSON.stringify(listed.body).includes(listed.body.items[0].openidMasked.slice(0, 4)), true);

  const patched = await request(app)
    .patch(`/api/admin/feedback/${id}`)
    .auth(TOKEN)
    .send({ status: "done", note: "已回复" });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.item.status, "done");

  const again = await request(app).get("/api/admin/feedback?status=done").auth(TOKEN);
  assert.equal(again.body.total, 1);
  assert.equal(again.body.items[0].status, "done");
  assert.equal(again.body.items[0].note, "已回复");

  const pending = await request(app).get("/api/admin/feedback?status=pending").auth(TOKEN);
  assert.equal(pending.body.total, 0);

  const row = getDb().prepare("SELECT status, note FROM feedback WHERE id = ?").get(id) as {
    status: string;
    note: string;
  };
  assert.equal(row.status, "done");
  assert.equal(row.note, "已回复");
  closeDb();
});
