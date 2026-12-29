const ADMIN = "plan-limits-admin";
process.env.MOCK_WX = "1";
process.env.ADMIN_TOKEN = ADMIN;

import assert from "assert";
import fs from "node:fs";
import Jimp from "jimp";
import { randomUUID } from "node:crypto";
import http from "http";
import test from "node:test";
import type { AddressInfo } from "net";
import { createApp } from "../src/index";
import { config } from "../src/config";
import { closeDb, ensureDb, getDb, nowIso } from "../src/db";
import { resetRateLimitBuckets } from "../src/rate-limit";
import { shanghaiYmd } from "../src/admin-time";
import { seedPlanTierLimitsIfNeeded, tierLimitsRow, writeAdminTierLimits } from "../src/plan-tier-config";
import { effectivePlanTierCounts, setUserPlan } from "../src/plan-service";

function clearPlanData(): void {
  getDb().exec("DELETE FROM plan_usage;");
  getDb().exec("DELETE FROM user_plans;");
  getDb().exec("DELETE FROM plan_tier_limits;");
  getDb().exec("DELETE FROM trial_packs;");
  getDb().exec("DELETE FROM ai_turn_charges;");
  seedPlanTierLimitsIfNeeded();
}

async function login(app: http.Server, code: string): Promise<{ base: string; token: string; uid: number }> {
  const port = (app.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  assert.equal(loginRes.status, 200);
  const { token, uid } = (await loginRes.json()) as { token: string; uid: number };
  return { base, token, uid };
}

test("admin plan-limits defaults 9/5 and 24/15", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  clearPlanData();
  const app = await createApp();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/api/admin/plan-limits`, {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      daily: { photoCap: number; rewriteCap: number };
      train: { photoCap: number; rewriteCap: number; talkCap: number; cycleCostCapNanos: number };
    };
    assert.equal(body.daily.photoCap, 9);
    assert.equal(body.daily.rewriteCap, 5);
    assert.equal(body.train.photoCap, 24);
    assert.equal(body.train.rewriteCap, 15);
    assert.equal(body.train.talkCap, 40);
    assert.equal(body.train.cycleCostCapNanos, 6_000_000_000);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    closeDb();
  }
});

test("admin plan-limits rejects invalid numbers", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  clearPlanData();
  const app = await createApp();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/api/admin/plan-limits`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ADMIN}`,
      },
      body: JSON.stringify({
        daily: { photoCap: -1, rewriteCap: 5 },
        train: { photoCap: 24, rewriteCap: 15 },
      }),
    });
    assert.equal(res.status, 400);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    closeDb();
  }
});

test("admin plan-limits rolls back both tiers when the train update fails", async () => {
  const db = await ensureDb();
  try {
    clearPlanData();
    db.exec(`CREATE TRIGGER reject_train_limit_update BEFORE UPDATE ON plan_tier_limits
      WHEN NEW.plan = 'train' BEGIN SELECT RAISE(ABORT, 'train limit fault'); END`);
    const daily = tierLimitsRow("daily");
    const train = tierLimitsRow("train");
    const dbBefore = fs.readFileSync(config.dbPath);

    assert.throws(() => writeAdminTierLimits({
      daily: { photoCap: 1, rewriteCap: 2 },
      train: { photoCap: 3, rewriteCap: 4, talkCap: 40, cycleCostCapNanos: 6_000_000_000 },
    }), /train limit fault/);

    assert.deepEqual(tierLimitsRow("daily"), daily);
    assert.deepEqual(tierLimitsRow("train"), train);
    assert.deepEqual(fs.readFileSync(config.dbPath), dbBefore);
  } finally {
    db.exec("DROP TRIGGER IF EXISTS reject_train_limit_update");
    closeDb();
  }
});

test("admin plan-limits saves both tiers with no existing rows", async () => {
  const db = await ensureDb();
  try {
    db.exec("DELETE FROM plan_tier_limits");
    const limits = {
      daily: { photoCap: 0, rewriteCap: 2 },
      train: { photoCap: 35, rewriteCap: 16, talkCap: 42, cycleCostCapNanos: 7_000_000_000 },
    };
    const written = writeAdminTierLimits(limits);
    assert.equal(written.daily.photoCap, limits.daily.photoCap);
    assert.equal(written.daily.rewriteCap, limits.daily.rewriteCap);
    assert.equal(written.train.photoCap, limits.train.photoCap);
    assert.equal(written.train.rewriteCap, limits.train.rewriteCap);
    closeDb();
    const reopened = await ensureDb();
    assert.deepEqual(reopened.prepare(
      `SELECT plan, photo_cap AS photoCap, rewrite_cap AS rewriteCap,
              talk_cap AS talkCap, cycle_cost_cap_nanos AS cycleCostCapNanos
       FROM plan_tier_limits WHERE plan = 'train'`
    ).all(), [
      { plan: "train", ...limits.train },
    ]);
  } finally {
    closeDb();
  }
});

/** 照片上传和模型回合使用与客户端相同的请求格式。 */
async function journalRequest(base: string, token: string, path: string, data?: object, method = data ? "POST" : "GET") {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (data && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
  return fetch(base + "/api/journal" + path, {
    headers, method, body: data instanceof FormData ? data : data && JSON.stringify(data),
  });
}

test("new photos charge once, a lower cap applies immediately and plan expiry restores daily limits", async () => {
  await ensureDb();
  clearPlanData();
  resetRateLimitBuckets();
  const app = await createApp(async () => ({ reply: "看到了。" }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { base, token, uid } = await login(server, "journal-quota");
    const other = await login(server, "journal-quota-other");
    const jpeg = await new Jimp(16, 16, 0x005500ff).getBufferAsync(Jimp.MIME_JPEG);
    const refs: string[] = [];
    for (let index = 0; index < 4; index++) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "test.jpg");
      const response = await journalRequest(base, index === 3 ? other.token : token, "/media", form);
      assert.equal(response.status, 201);
      refs.push((await response.json()).ref);
    }
    const day = shanghaiYmd();
    const used = () => Number(getDb().prepare("SELECT photos FROM plan_usage WHERE user_id=? AND day=?").get(uid, day)?.photos ?? 0);
    assert.equal(used(), 0);
    // 日常档改用体验包：把新用户自动发放的体验包识图张数调成 1。
    getDb().prepare("UPDATE trial_packs SET photo_quota=1 WHERE user_id=?").run(uid);
    const first = { threadId: day, expectedRevision: 0, draftRevision: 0, operationId: randomUUID(), content: "", photoRefs: [refs[0]] };
    assert.equal((await journalRequest(base, token, "/turn", first)).status, 200);
    assert.equal((await journalRequest(base, token, "/turn", first)).status, 200);
    assert.equal(used(), 1);
    const second = { ...first, operationId: randomUUID(), photoRefs: [refs[1]] };
    assert.equal((await journalRequest(base, token, "/turn", { ...second, photoRefs: [refs[3]] })).status, 400);
    const capped = await journalRequest(base, token, "/turn", second);
    assert.equal(capped.status, 403);
    const cappedBody = await capped.json();
    assert.equal(cappedBody.error, "plan_limit");
    assert.equal(cappedBody.kind, "photo");
    assert.match(cappedBody.message, /识图/);
    setUserPlan(uid, "train", null);
    assert.equal((await journalRequest(base, token, "/turn", second)).status, 200);
    setUserPlan(uid, "train", new Date(Date.now() - 60_000).toISOString());
    assert.equal((await journalRequest(base, token, "/turn", { ...second, operationId: randomUUID(), photoRefs: [refs[2]] })).status, 403);
    setUserPlan(uid, "own", null);
    assert.equal((await journalRequest(base, token, "/turn", { ...second, operationId: randomUUID(), photoRefs: [refs[2]] })).status, 200);
    assert.equal(used(), 3);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
});

test("model writing quota commits with the document, keeps blocked writing as a draft and respects the pen style", async () => {
  await ensureDb();
  clearPlanData();
  resetRateLimitBuckets();
  let generated = 0;
  const app = await createApp(async (context) => {
    assert.equal(context.writingStyle, "quiet");
    return { reply: "整理好了。", draft: { markdown: "# 训练\n\n版本 " + ++generated, sourceMessageIds: [], photoRefs: [] }, save: true };
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { base, token, uid } = await login(server, "journal-rewrite");
    setUserPlan(uid, "train", null);
    getDb().prepare("UPDATE plan_tier_limits SET rewrite_cap=1 WHERE plan='train'").run();
    const preference = await fetch(base + "/api/me/preferences", {
      method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ penStyle: "quiet" }),
    });
    assert.equal(preference.status, 200);
    const day = shanghaiYmd();
    /** 每个新操作使用用户已经看见的正式版本。 */
    const turn = (expectedRevision: number) => ({
      threadId: day, expectedRevision, draftRevision: 0, operationId: randomUUID(), content: "帮我写篇日记存起来，简单一点", photoRefs: [],
    });
    const first = turn(0);
    assert.equal((await (await journalRequest(base, token, "/turn", first)).json()).document.revision, 1);
    assert.equal((await (await journalRequest(base, token, "/turn", first)).json()).document.revision, 1);
    assert.equal((await (await journalRequest(base, token, "/turn", turn(1))).json()).document.revision, 2);
    const blocked = await (await journalRequest(base, token, "/turn", turn(2))).json();
    assert.equal(blocked.document, undefined);
    assert.match(blocked.messages[1].content, /重写次数已用完/);
    assert.equal(blocked.draft.markdown, "# 训练\n\n版本 3");
    const current = (await (await journalRequest(base, token, "/documents")).json()).documents[0];
    const manual = await journalRequest(base, token, "/documents/" + current.id, {
      ...current, ...turn(2), businessDate: day, draftRevision: blocked.draft.revision, markdown: "手写正文",
    }, "PUT");
    assert.equal(manual.status, 200);
    assert.equal((await manual.json()).markdown, "手写正文");
    assert.equal(getDb().prepare("SELECT body_writes FROM plan_usage WHERE user_id=? AND day=?").get(uid, day)?.body_writes, 2);
    assert.equal(generated, 3);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
});

test("admin users cards sum effective plan tiers for all users", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  clearPlanData();
  const app = await createApp();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    const before = effectivePlanTierCounts();
    const uDaily = await login(server, "tier-card-daily");
    const uOwn = await login(server, "tier-card-own");
    const uTrain = await login(server, "tier-card-train");
    const uExpired = await login(server, "tier-card-expired");
    const { base } = uDaily;
    const adminHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ADMIN}`,
    };
    const setPlan = async (uid: number, body: object) => {
      const res = await fetch(`${base}/api/admin/users/${uid}/plan`, {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 200);
    };
    await setPlan(uOwn.uid, { plan: "own" });
    await setPlan(uTrain.uid, { plan: "train", expiresAt: null });
    const past = new Date(Date.now() - 60_000).toISOString();
    getDb()
      .prepare(
        "INSERT INTO user_plans (user_id, plan, expires_at, updated_at) VALUES (?, 'train', ?, ?)"
      )
      .run(uExpired.uid, past, nowIso());

    const counts = effectivePlanTierCounts();
    assert.equal(counts.own, before.own + 1);
    assert.equal(counts.train, before.train + 1);
    assert.equal(counts.daily, before.daily + 2);

    const usersRes = await fetch(`${base}/api/admin/users?limit=1&offset=0`, {
      headers: { Authorization: `Bearer ${ADMIN}` },
    });
    assert.equal(usersRes.status, 200);
    const users = (await usersRes.json()) as {
      cards: { total: number; daily: number; train: number; own: number };
    };
    assert.equal(users.cards.daily, counts.daily);
    assert.equal(users.cards.train, counts.train);
    assert.equal(users.cards.own, counts.own);
    assert.equal(users.cards.daily + users.cards.train + users.cards.own, users.cards.total);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    closeDb();
  }
});
