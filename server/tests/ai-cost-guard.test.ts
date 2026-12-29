/** 勤练费用兜底、防刷上限、自用记账与费用估算口径。 */
const ADMIN = "ai-cost-admin";
process.env.MOCK_WX = "1";
process.env.ADMIN_TOKEN = ADMIN;

import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import test from "node:test";
import Jimp from "jimp";
import {
  CACHED_INPUT_NANOS_PER_TOKEN,
  OUTPUT_NANOS_PER_TOKEN,
  PHOTO_ESTIMATE_TOKENS,
  UNCACHED_INPUT_NANOS_PER_TOKEN,
  costFromUsage,
  estimateTurnReservedNanos,
} from "../src/billing/pricing";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import { resetRateLimitBuckets } from "../src/rate-limit";
import { shanghaiYmd } from "../src/admin-time";
import { resetTrialPackConfigForTests } from "../src/billing/trial-packs";
import { resetUserLocksForTests } from "../src/billing/concurrency";
import { addDaysYmd } from "../src/admin-time";
import { setUserPlan } from "../src/plan-service";
import type { JournalModel } from "../src/journal-model";

type AppHandle = { base: string; close: () => Promise<void> };

function resetTables(): void {
  const db = getDb();
  db.exec("DELETE FROM ai_turn_charges; DELETE FROM trial_packs; DELETE FROM plan_usage; DELETE FROM user_plans; DELETE FROM users; DELETE FROM plan_tier_limits;");
  resetTrialPackConfigForTests();
  resetUserLocksForTests();
}

async function startApp(model: JournalModel = async () => ({ reply: "收到。" })): Promise<AppHandle> {
  await ensureDb();
  resetTables();
  resetRateLimitBuckets();
  const server = http.createServer(await createApp(model));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function login(base: string, code: string): Promise<{ token: string; uid: number }> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as { token: string; uid: number };
}

async function adminRequest(base: string, path: string, method = "GET", body?: object): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${ADMIN}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${base}/api/admin${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function journalRequest(
  base: string,
  token: string,
  path: string,
  data?: object,
  method = data ? "POST" : "GET"
): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (data && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
  return fetch(`${base}/api/journal${path}`, {
    method,
    headers,
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
  });
}

async function uploadPhoto(base: string, token: string): Promise<string> {
  const jpeg = await new Jimp(24, 24, 0x884422ff).getBufferAsync(Jimp.MIME_JPEG);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "test.jpg");
  const res = await journalRequest(base, token, "/media", form);
  assert.equal(res.status, 201);
  return (await res.json()).ref;
}

function turnBody(operationId: string, content: string, photoRefs: string[] = [], threadId = shanghaiYmd()) {
  return { threadId, expectedRevision: 0, draftRevision: 0, operationId, content, photoRefs };
}

test("AI cost math uses integer nanos, cache read price and photo-count-only reserve estimate", () => {
  assert.equal(CACHED_INPUT_NANOS_PER_TOKEN, 40);
  assert.equal(UNCACHED_INPUT_NANOS_PER_TOKEN, 2_000);
  assert.equal(OUTPUT_NANOS_PER_TOKEN, 8_000);
  assert.equal(costFromUsage({ inputTokens: 2_000, cachedInputTokens: 1_000, outputTokens: 500 }), 1_000 * 40 + 1_000 * 2_000 + 500 * 8_000);
  assert.equal(costFromUsage({ inputTokens: 2_000, inputTokenDetails: { cacheReadTokens: 1_000 }, outputTokens: 500 }), 1_000 * 40 + 1_000 * 2_000 + 500 * 8_000);
  assert.equal(costFromUsage({ inputTokens: 2_000, cachedInputTokens: 5_000, outputTokens: 500 }), 2_000 * 40 + 500 * 8_000);
  assert.equal(costFromUsage({ inputTokens: 2_000, outputTokens: 500 }), 2_000 * 2_000 + 500 * 8_000);

  const noPhoto = estimateTurnReservedNanos({ text: "训练", photoCount: 0 });
  const onePhoto = estimateTurnReservedNanos({ text: "训练", photoCount: 1 });
  const twoPhotos = estimateTurnReservedNanos({ text: "训练", photoCount: 2 });
  assert.equal(onePhoto.photoTokens, PHOTO_ESTIMATE_TOKENS);
  assert.equal(onePhoto.reservedNanos - noPhoto.reservedNanos, PHOTO_ESTIMATE_TOKENS * UNCACHED_INPUT_NANOS_PER_TOKEN);
  assert.equal(twoPhotos.reservedNanos - onePhoto.reservedNanos, PHOTO_ESTIMATE_TOKENS * UNCACHED_INPUT_NANOS_PER_TOKEN);
  assert.equal(noPhoto.reservedNanos, noPhoto.inputTokens * 2_000 + noPhoto.outputTokens * 8_000);
  const longerText = estimateTurnReservedNanos({ text: "训练" + "啊".repeat(1_000), photoCount: 2 });
  assert.equal(longerText.photoTokens, twoPhotos.photoTokens);
  assert.ok(longerText.reservedNanos > twoPhotos.reservedNanos);
});

test("train daily talk cap blocks over limit without charging photos or saving user message", async () => {
  const app = await startApp(async () => ({ reply: "收到。" }));
  try {
    const user = await login(app.base, "train-talk-cap");
    setUserPlan(user.uid, "train", null);
    const patch = await adminRequest(app.base, "/plan-limits", "PATCH", {
      daily: { photoCap: 9, rewriteCap: 5 },
      train: { photoCap: 24, rewriteCap: 15, talkCap: 2, cycleCostCapNanos: 6_000_000_000 },
    });
    assert.equal(patch.status, 200);
    const patched = (await patch.json()) as any;
    assert.equal(patched.limits.train.talkCap, 2);
    assert.equal(patched.limits.train.cycleCostCapNanos, 6_000_000_000);
    assert.equal(patched.limits.train.cycleCostCapYuan, 6);

    const day = shanghaiYmd();
    const photo = await uploadPhoto(app.base, user.token);
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第一轮", [], day))).status, 200);
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第二轮", [], day))).status, 200);
    const messagesBefore = (getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n;
    assert.equal(messagesBefore, 4);

    const blockedOp = randomUUID();
    const blocked = await journalRequest(app.base, user.token, "/turn", turnBody(blockedOp, "第三轮", [photo], day));
    assert.equal(blocked.status, 403);
    const blockedBody = (await blocked.json()) as any;
    assert.equal(blockedBody.error, "plan_limit");
    assert.equal(blockedBody.kind, "talk");
    assert.match(blockedBody.message, /2 轮/);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n, messagesBefore);
    assert.equal(Number((getDb().prepare("SELECT photos FROM plan_usage WHERE user_id = ? AND day = ?").get(user.uid, day) as { photos?: number } | undefined)?.photos || 0), 0);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM ai_turn_charges WHERE user_id = ? AND status = 'pending'").get(user.uid) as { n: number }).n, 0);

    const raise = await adminRequest(app.base, "/plan-limits", "PATCH", {
      daily: { photoCap: 9, rewriteCap: 5 },
      train: { photoCap: 24, rewriteCap: 15, talkCap: 3, cycleCostCapNanos: 6_000_000_000 },
    });
    assert.equal(raise.status, 200);
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(blockedOp, "第三轮", [photo], day))).status, 200);
  } finally {
    await app.close();
    closeDb();
  }
});

test("train 30-day rolling cost cap blocks over limit and ignores older settled charges", async () => {
  const app = await startApp(async () => ({ reply: "收到。" }));
  try {
    const user = await login(app.base, "train-cost-cap");
    setUserPlan(user.uid, "train", null);
    const patch = await adminRequest(app.base, "/plan-limits", "PATCH", {
      daily: { photoCap: 9, rewriteCap: 5 },
      train: { photoCap: 24, rewriteCap: 15, talkCap: 100, cycleCostCapNanos: 30_000_000 },
    });
    assert.equal(patch.status, 200);
    const day = shanghaiYmd();
    const oldDay = addDaysYmd(day, -31);
    const oldIso = new Date(Date.now() - 31 * 86_400_000).toISOString();
    getDb().prepare(
      `INSERT INTO ai_turn_charges
       (user_id, operation_id, thread_id, day, model, plan, trial_pack_id, status, reserved_nanos,
        charged_nanos, input_tokens, cached_input_tokens, output_tokens, outcome, created_at, settled_at)
       VALUES (?, 'old-charge', ?, ?, 'deepseek-flash', 'train', NULL, 'settled', 100000000000,
               100000000000, 0, 0, 0, 'ok', ?, ?)`
    ).run(user.uid, oldDay, oldDay, oldIso, oldIso);
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第一轮", [], day))).status, 200);
    const messagesAfterFirst = (getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n;
    const charged = getDb().prepare("SELECT reserved_nanos, charged_nanos, status FROM ai_turn_charges WHERE user_id = ? AND operation_id != 'old-charge' ORDER BY id DESC LIMIT 1").get(user.uid) as { reserved_nanos: number; charged_nanos: number; status: string };
    assert.equal(charged.status, "settled");
    assert.ok(charged.reserved_nanos > 22_000_000);
    assert.ok(charged.charged_nanos > 22_000_000);

    const blockedOp = randomUUID();
    const second = await journalRequest(app.base, user.token, "/turn", turnBody(blockedOp, "第二轮", [], day));
    assert.equal(second.status, 403);
    const blockedBody = (await second.json()) as any;
    assert.equal(blockedBody.error, "plan_limit");
    assert.equal(blockedBody.kind, "cost");
    assert.match(blockedBody.message, /30 天|费用/);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n, messagesAfterFirst);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ? AND operation_id = ?").get(user.uid, blockedOp) as { n: number }).n, 0);
  } finally {
    await app.close();
    closeDb();
  }
});

test("self tier is not capped but still records ledger and does not consume trial pack", async () => {
  const app = await startApp(async () => ({
    reply: "收到。",
    usage: { inputTokens: 2_000, cachedInputTokens: 1_000, outputTokens: 500, totalTokens: 2_500 },
  }));
  try {
    const user = await login(app.base, "self-ledger");
    setUserPlan(user.uid, "own", null);
    getDb().exec("UPDATE plan_tier_limits SET photo_cap=0, rewrite_cap=0, talk_cap=0, cycle_cost_cap_nanos=0");
    const day = shanghaiYmd();
    getDb().prepare(
      `INSERT INTO ai_turn_charges
       (user_id, operation_id, thread_id, day, model, plan, trial_pack_id, status, reserved_nanos,
        charged_nanos, input_tokens, cached_input_tokens, output_tokens, outcome, created_at, settled_at)
       VALUES (?, 'old-self-charge', ?, ?, 'deepseek-flash', 'own', NULL, 'settled', 999999999999,
               999999999999, 0, 0, 0, 'ok', ?, ?)`
    ).run(user.uid, day, day, new Date().toISOString(), new Date().toISOString());
    const photo = await uploadPhoto(app.base, user.token);
    resetRateLimitBuckets();
    const op = randomUUID();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(op, "看图", [photo], day))).status, 200);
    const charge = getDb().prepare(
      `SELECT plan, trial_pack_id, status, reserved_nanos, charged_nanos, input_tokens,
              cached_input_tokens, output_tokens, outcome, settled_at
       FROM ai_turn_charges WHERE user_id = ? AND operation_id = ?`
    ).get(user.uid, op) as any;
    assert.equal(charge.plan, "own");
    assert.equal(charge.trial_pack_id, null);
    assert.equal(charge.status, "settled");
    assert.ok(charge.reserved_nanos > 0);
    assert.equal(charge.charged_nanos, 1_000 * 40 + 1_000 * 2_000 + 500 * 8_000);
    assert.equal(charge.input_tokens, 2_000);
    assert.equal(charge.cached_input_tokens, 1_000);
    assert.equal(charge.output_tokens, 500);
    assert.equal(charge.outcome, "ok");
    assert.ok(charge.settled_at);

    const pack = getDb().prepare("SELECT photos_used, talks_used, cost_used_nanos FROM trial_packs WHERE user_id = ?").get(user.uid) as { photos_used: number; talks_used: number; cost_used_nanos: number };
    assert.equal(pack.photos_used, 0);
    assert.equal(pack.talks_used, 0);
    assert.equal(pack.cost_used_nanos, 0);
    assert.equal(Number((getDb().prepare("SELECT photos FROM plan_usage WHERE user_id = ? AND day = ?").get(user.uid, day) as { photos?: number } | undefined)?.photos || 0), 1);
  } finally {
    await app.close();
    closeDb();
  }
});

test("reserved_nanos for a photo turn depends only on photo count and pure text, not image bytes", async () => {
  const app = await startApp(async () => ({ reply: "收到。" }));
  try {
    const user = await login(app.base, "reserve-photo-estimate");
    setUserPlan(user.uid, "own", null);
    const day = shanghaiYmd();
    const photo = await uploadPhoto(app.base, user.token);
    const content = "看一下这张图";
    const op = randomUUID();
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(op, content, [photo], day))).status, 200);
    const charge = getDb().prepare("SELECT reserved_nanos FROM ai_turn_charges WHERE user_id = ? AND operation_id = ?").get(user.uid, op) as { reserved_nanos: number };
    const expected = estimateTurnReservedNanos({ text: content, photoCount: 1 });
    assert.equal(charge.reserved_nanos, expected.reservedNanos);
    assert.equal(expected.photoTokens, PHOTO_ESTIMATE_TOKENS);
    assert.ok(charge.reserved_nanos < 50_000_000);
  } finally {
    await app.close();
    closeDb();
  }
});
