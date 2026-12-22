process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import request from "./request";
import { seedJournal } from "./seed-journal";

test("new user login onboarded false", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const login = await request(app).post("/api/auth/login").send({ code: "onboard-new" });
  assert.equal(login.status, 200);
  assert.equal(login.body.onboarded, false);
  closeDb();
});

test("PUT profile onboarded then login restores", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const login = await request(app).post("/api/auth/login").send({ code: "onboard-put" });
  const token = login.body.token as string;
  const put = await request(app)
    .put("/api/user/profile")
    .auth(token)
    .send({ nick: "阿强", years: "3 年", goal: "增肌", onboarded: true });
  assert.equal(put.status, 200);
  assert.equal(put.body.onboarded, true);
  assert.equal(put.body.nick, "阿强");

  const again = await request(app).post("/api/auth/login").send({ code: "onboard-put" });
  assert.equal(again.body.onboarded, true);
  assert.equal(again.body.profile.nick, "阿强");
  assert.equal(again.body.profile.years, "3 年");
  assert.equal(again.body.profile.goal, "增肌");

  const got = await request(app).get("/api/user/profile").auth(token);
  assert.equal(got.status, 200);
  assert.equal(got.body.onboarded, true);
  closeDb();
});

test("user with saved entries is onboarded on login", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM users;");
  const app = await createApp();
  const login = await request(app).post("/api/auth/login").send({ code: "onboard-entry" });
  const uid = login.body.uid as number;
  seedJournal(uid, "2026-12-18");
  getDb().prepare("UPDATE users SET onboarded = 0 WHERE id = ?").run(uid);

  const again = await request(app).post("/api/auth/login").send({ code: "onboard-entry" });
  assert.equal(again.body.onboarded, true);
  closeDb();
});
