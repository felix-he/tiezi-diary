process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import { mockOpenidFromCode } from "../src/auth";
import request from "./request";

test("mockOpenidFromCode uses installId only when provided", () => {
  process.env.MOCK_WX = "1";
  const a = mockOpenidFromCode("code-a", "install-1");
  const b = mockOpenidFromCode("code-b", "install-1");
  const c = mockOpenidFromCode("code-a", "install-2");
  const d = mockOpenidFromCode("code-a");
  const e = mockOpenidFromCode("code-b");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(d, e);
});

test("same installId different codes share uid", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const first = await request(app)
    .post("/api/auth/login")
    .send({ code: "wx-code-1", installId: "dev-install-alpha" });
  const second = await request(app)
    .post("/api/auth/login")
    .send({ code: "wx-code-2", installId: "dev-install-alpha" });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.body.uid, second.body.uid);
  assert.equal(first.body.openid, second.body.openid);
  closeDb();
});

test("different installId yields different uid", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const a = await request(app)
    .post("/api/auth/login")
    .send({ code: "same-code", installId: "install-x" });
  const b = await request(app)
    .post("/api/auth/login")
    .send({ code: "same-code", installId: "install-y" });
  assert.notEqual(a.body.uid, b.body.uid);
  closeDb();
});

test("no installId keeps code-based isolation", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const a = await request(app).post("/api/auth/login").send({ code: "te-user-a" });
  const b = await request(app).post("/api/auth/login").send({ code: "te-user-b" });
  assert.notEqual(a.body.uid, b.body.uid);
  assert.notEqual(a.body.openid, b.body.openid);
  closeDb();
});