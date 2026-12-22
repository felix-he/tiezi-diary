process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import request from "./request";

const TOKEN = "test-admin-token";

async function boot() {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM ai_calls;");
  getDb().exec("DELETE FROM wx_visit_daily;");
  getDb().exec("DELETE FROM feedback;");
  getDb().exec("DELETE FROM users;");
  return createApp();
}

test("GET /api/admin/overview without token is 401", async () => {
  const app = await boot();
  const res = await request(app).get("/api/admin/overview");
  assert.equal(res.status, 401);
  closeDb();
});

test("GET /api/admin/overview with wrong token is 401", async () => {
  const app = await boot();
  const res = await request(app).get("/api/admin/overview").auth("nope");
  assert.equal(res.status, 401);
  closeDb();
});

test("ADMIN_TOKEN empty yields 503", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = "";
  await ensureDb();
  const app = await createApp();
  const login = await request(app).post("/api/admin/login").send({ token: "x" });
  assert.equal(login.status, 503);
  const overview = await request(app).get("/api/admin/overview").auth("x");
  assert.equal(overview.status, 503);
  closeDb();
});

test("POST /api/admin/login accepts env token then overview works", async () => {
  const app = await boot();
  const bad = await request(app).post("/api/admin/login").send({ token: "wrong" });
  assert.equal(bad.status, 401);
  const ok = await request(app).post("/api/admin/login").send({ token: TOKEN });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  const overview = await request(app).get("/api/admin/overview").auth(TOKEN);
  assert.equal(overview.status, 200);
  closeDb();
});

test("user JWT cannot access admin", async () => {
  const app = await boot();
  const login = await request(app).post("/api/auth/login").send({ code: "admin-deny" });
  assert.equal(login.status, 200);
  const res = await request(app).get("/api/admin/users").auth(login.body.token);
  assert.equal(res.status, 401);
  closeDb();
});
