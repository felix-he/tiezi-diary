/** 体验包：自动发放、后台配置与手动发放、到期优先扣减、拦截、非 AI 可用与并发锁。 */
const ADMIN = "trial-pack-admin";
process.env.MOCK_WX = "1";
process.env.ADMIN_TOKEN = ADMIN;

import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import test from "node:test";
import Jimp from "jimp";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import { resetRateLimitBuckets } from "../src/rate-limit";
import { shanghaiYmd } from "../src/admin-time";
import { resetTrialPackConfigForTests } from "../src/billing/trial-packs";
import { resetUserLocksForTests } from "../src/billing/concurrency";
import type { JournalModel } from "../src/journal-model";

type AppHandle = { base: string; close: () => Promise<void> };

function resetBillingTables(): void {
  const db = getDb();
  db.exec("DELETE FROM ai_turn_charges;");
  db.exec("DELETE FROM trial_packs;");
  db.exec("DELETE FROM plan_usage;");
  db.exec("DELETE FROM user_plans;");
  db.exec("DELETE FROM users;");
  db.exec("DELETE FROM plan_tier_limits;");
  db.exec("DELETE FROM trial_pack_templates;");
  resetTrialPackConfigForTests();
  resetUserLocksForTests();
}

async function startApp(model: JournalModel = async () => ({ reply: "收到。" })): Promise<AppHandle> {
  await ensureDb();
  resetBillingTables();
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
  const jpeg = await new Jimp(16, 16, 0x336699ff).getBufferAsync(Jimp.MIME_JPEG);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "test.jpg");
  const res = await journalRequest(base, token, "/media", form);
  assert.equal(res.status, 201);
  return (await res.json()).ref;
}

function turnBody(operationId: string, content: string, photoRefs: string[] = [], threadId = shanghaiYmd()) {
  return { threadId, expectedRevision: 0, draftRevision: 0, operationId, content, photoRefs };
}

async function packItems(base: string, uid: number): Promise<any[]> {
  const res = await adminRequest(base, `/users/${uid}/trial-packs`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { items: any[]; packs: any[] };
  assert.deepEqual(body.items, body.packs);
  return body.items;
}

test("new user auto-grants one default trial pack idempotently and respects autoGrantNewUser", async () => {
  const app = await startApp();
  try {
    const user = await login(app.base, "trial-auto-1");
    const items = await packItems(app.base, user.uid);
    assert.equal(items.length, 1);
    const pack = items[0];
    assert.equal(pack.source, "default_new_user");
    assert.equal(pack.validDays, 7);
    assert.equal(pack.photoQuota, 15);
    assert.equal(pack.talkQuota, 15);
    assert.equal(pack.costCapNanos, 500_000_000);
    assert.equal(pack.costCapYuan, 0.5);
    assert.equal(pack.photosRemaining, 15);
    assert.equal(pack.talksRemaining, 15);
    assert.equal(pack.status, "active");
    assert.equal(pack.active, true);
    assert.ok(new Date(pack.expiresAt).getTime() > Date.now());

    await login(app.base, "trial-auto-1");
    assert.equal((await packItems(app.base, user.uid)).length, 1);

    const configRes = await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    assert.equal(configRes.status, 200);
    const offUser = await login(app.base, "trial-auto-off");
    assert.equal((await packItems(app.base, offUser.uid)).length, 0);
  } finally {
    await app.close();
    closeDb();
  }
});

test("admin updates trial pack config immediately for new grants", async () => {
  const app = await startApp();
  try {
    const update = await adminRequest(app.base, "/trial-pack-config", "PUT", {
      autoGrantNewUser: true,
      validDays: 10,
      photoQuota: 3,
      talkQuota: 4,
      costCapYuan: 0.25,
    });
    assert.equal(update.status, 200);
    const updated = (await update.json()) as any;
    assert.equal(updated.ok, true);
    assert.equal(updated.validDays, 10);
    assert.equal(updated.photoQuota, 3);
    assert.equal(updated.talkQuota, 4);
    assert.equal(updated.costCapNanos, 250_000_000);
    assert.equal(updated.config.costCapYuan, 0.25);

    const read = await adminRequest(app.base, "/trial-pack-config");
    assert.equal(read.status, 200);
    const config = (await read.json()) as any;
    assert.equal(config.validDays, 10);
    assert.equal(config.costCapNanos, 250_000_000);
    assert.equal((await adminRequest(app.base, "/trial-pack-config", "PUT", { photoQuota: -1 })).status, 400);
    assert.equal((await adminRequest(app.base, "/trial-pack-config", "PUT", { costCapYuan: -0.01 })).status, 400);

    const user = await login(app.base, "trial-config-user");
    const packs = await packItems(app.base, user.uid);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].photoQuota, 3);
    assert.equal(packs[0].talkQuota, 4);
    assert.equal(packs[0].validDays, 10);
    assert.equal(packs[0].costCapNanos, 250_000_000);

    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      useDefault: true,
      note: "回归活动",
    });
    assert.equal(grant.status, 200);
    const after = await packItems(app.base, user.uid);
    assert.equal(after.length, 2);
    const manual = after.find((item) => item.note === "回归活动");
    assert.ok(manual);
    assert.equal(manual.source, "manual");
    assert.equal(manual.photoQuota, 3);
    assert.equal(manual.talkQuota, 4);
    assert.equal(manual.costCapNanos, 250_000_000);
  } finally {
    await app.close();
    closeDb();
  }
});

test("admin manually grants custom activity pack with note and lists active and history", async () => {
  const app = await startApp();
  try {
    const user = await login(app.base, "trial-manual-user");
    const grantRes = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 5,
      photoQuota: 2,
      talkQuota: 1,
      costCapYuan: 0.1,
      note: "元旦活动",
    });
    assert.equal(grantRes.status, 200);
    const granted = (await grantRes.json()) as any;
    assert.equal(granted.ok, true);
    assert.equal(granted.pack.note, "元旦活动");
    assert.equal(granted.pack.photoQuota, 2);
    assert.equal(granted.pack.talkQuota, 1);
    assert.equal(granted.pack.costCapNanos, 100_000_000);
    assert.equal(granted.pack.photosRemaining, 2);
    assert.equal(granted.pack.talksRemaining, 1);
    assert.equal(granted.pack.status, "active");

    const items = await packItems(app.base, user.uid);
    assert.equal(items.length, 2);
    const activity = items.find((item) => item.note === "元旦活动");
    assert.ok(activity);
    assert.equal(activity.expiresAt > new Date().toISOString(), true);
    assert.equal((await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", { photoQuota: -2 })).status, 400);
    assert.equal((await adminRequest(app.base, "/users/999999/trial-packs", "POST", {})).status, 404);

    getDb()
      .prepare("UPDATE trial_packs SET expires_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 60_000).toISOString(), activity.id);
    const history = await packItems(app.base, user.uid);
    const expired = history.find((item) => item.id === activity.id);
    assert.ok(expired);
    assert.equal(expired.status, "expired");
    assert.equal(expired.active, false);
    assert.equal(history[0].active, true);
  } finally {
    await app.close();
    closeDb();
  }
});

test("multiple active trial packs consume earliest expiry first and fall back after exhaustion", async () => {
  const app = await startApp(async () => ({ reply: "好的。" }));
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-multi-pack");
    const now = new Date();
    const early = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 1, photoQuota: 5, talkQuota: 1, costCapYuan: 0.5, note: "先到期",
    });
    assert.equal(early.status, 200);
    const earlyPack = ((await early.json()) as any).pack;
    const late = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 5, photoQuota: 5, talkQuota: 5, costCapYuan: 0.5, note: "后到期",
    });
    assert.equal(late.status, 200);
    const latePack = ((await late.json()) as any).pack;
    getDb().prepare("UPDATE trial_packs SET expires_at = ? WHERE id = ?")
      .run(new Date(now.getTime() + 86_400_000).toISOString(), earlyPack.id);
    getDb().prepare("UPDATE trial_packs SET expires_at = ? WHERE id = ?")
      .run(new Date(now.getTime() + 5 * 86_400_000).toISOString(), latePack.id);

    const day = shanghaiYmd();
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第一轮", [], day))).status, 200);
    const afterFirst = await packItems(app.base, user.uid);
    const firstEarly = afterFirst.find((item) => item.id === earlyPack.id);
    const firstLate = afterFirst.find((item) => item.id === latePack.id);
    assert.equal(firstEarly.talksUsed, 1);
    assert.equal(firstEarly.talksRemaining, 0);
    assert.equal(firstLate.talksUsed, 0);
    assert.ok(firstEarly.costUsedNanos > 0);
    assert.equal(firstEarly.status, "exhausted");

    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第二轮", [], day))).status, 200);
    const afterSecond = await packItems(app.base, user.uid);
    assert.equal(afterSecond.find((item) => item.id === earlyPack.id).talksUsed, 1);
    assert.equal(afterSecond.find((item) => item.id === latePack.id).talksUsed, 1);
    assert.ok(afterSecond.find((item) => item.id === latePack.id).costUsedNanos > 0);

    const charges = getDb()
      .prepare("SELECT trial_pack_id, status, charged_nanos FROM ai_turn_charges WHERE user_id = ? ORDER BY id")
      .all(user.uid) as { trial_pack_id: number | null; status: string; charged_nanos: number }[];
    assert.equal(charges.length, 2);
    assert.equal(charges[0].trial_pack_id, earlyPack.id);
    assert.equal(charges[1].trial_pack_id, latePack.id);
    assert.ok(charges.every((row) => row.status === "settled" && row.charged_nanos > 0));
  } finally {
    await app.close();
    closeDb();
  }
});

test("expired, photo, talk and cost limits return 403 plan_limit with gentle messages", async () => {
  const app = await startApp(async () => ({ reply: "收到。" }));
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const day = shanghaiYmd();

    const none = await login(app.base, "trial-kind-none");
    resetRateLimitBuckets();
    const noneBlocked = await journalRequest(app.base, none.token, "/turn", turnBody(randomUUID(), "你好", [], day));
    assert.equal(noneBlocked.status, 403);
    const noneBody = (await noneBlocked.json()) as any;
    assert.equal(noneBody.error, "plan_limit");
    assert.equal(noneBody.kind, "trial");
    assert.match(noneBody.message, /体验包/);

    const expiredUser = await login(app.base, "trial-kind-expired");
    const expiredGrant = await adminRequest(app.base, `/users/${expiredUser.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 5, costCapYuan: 0.5,
    });
    const expiredPack = ((await expiredGrant.json()) as any).pack;
    getDb().prepare("UPDATE trial_packs SET expires_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 60_000).toISOString(), expiredPack.id);
    resetRateLimitBuckets();
    const expiredBlocked = await journalRequest(app.base, expiredUser.token, "/turn", turnBody(randomUUID(), "你好", [], day));
    assert.equal(expiredBlocked.status, 403);
    assert.equal(((await expiredBlocked.json()) as any).kind, "trial");

    const talkUser = await login(app.base, "trial-kind-talk");
    await adminRequest(app.base, `/users/${talkUser.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 1, costCapYuan: 0.5,
    });
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, talkUser.token, "/turn", turnBody(randomUUID(), "第一轮", [], day))).status, 200);
    const talkBlocked = await journalRequest(app.base, talkUser.token, "/turn", turnBody(randomUUID(), "第二轮", [], day));
    assert.equal(talkBlocked.status, 403);
    const talkBody = (await talkBlocked.json()) as any;
    assert.equal(talkBody.error, "plan_limit");
    assert.equal(talkBody.kind, "talk");
    assert.match(talkBody.message, /对话轮次/);

    const photoUser = await login(app.base, "trial-kind-photo");
    await adminRequest(app.base, `/users/${photoUser.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 1, talkQuota: 5, costCapYuan: 0.5,
    });
    const photoA = await uploadPhoto(app.base, photoUser.token);
    const photoB = await uploadPhoto(app.base, photoUser.token);
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, photoUser.token, "/turn", turnBody(randomUUID(), "看图", [photoA], day))).status, 200);
    const photoBlocked = await journalRequest(app.base, photoUser.token, "/turn", turnBody(randomUUID(), "再看", [photoB], day));
    assert.equal(photoBlocked.status, 403);
    const photoBody = (await photoBlocked.json()) as any;
    assert.equal(photoBody.error, "plan_limit");
    assert.equal(photoBody.kind, "photo");
    assert.match(photoBody.message, /识图/);

    const costUser = await login(app.base, "trial-kind-cost");
    await adminRequest(app.base, `/users/${costUser.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 5, costCapYuan: 0.000001,
    });
    resetRateLimitBuckets();
    const costBlocked = await journalRequest(app.base, costUser.token, "/turn", turnBody(randomUUID(), "你好", [], day));
    assert.equal(costBlocked.status, 403);
    const costBody = (await costBlocked.json()) as any;
    assert.equal(costBody.error, "plan_limit");
    assert.equal(costBody.kind, "cost");
    assert.match(costBody.message, /费用/);
  } finally {
    await app.close();
    closeDb();
  }
});

test("blocked daily turn keeps photo quota, plan_usage and chat messages untouched", async () => {
  const app = await startApp(async () => ({ reply: "看到了。" }));
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-block-no-dirty");
    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 2, talkQuota: 1, costCapYuan: 0.5,
    });
    const pack = ((await grant.json()) as any).pack;
    const day = shanghaiYmd();
    const photo = await uploadPhoto(app.base, user.token);
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第一轮", [photo], day))).status, 200);
    const messagesAfterFirst = (getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n;
    assert.equal(messagesAfterFirst, 2);
    const usageAfterFirst = Number((getDb().prepare("SELECT photos FROM plan_usage WHERE user_id = ? AND day = ?").get(user.uid, day) as { photos?: number } | undefined)?.photos || 0);
    assert.equal(usageAfterFirst, 1);

    const blocked = await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第二轮", [], day));
    assert.equal(blocked.status, 403);
    assert.equal(((await blocked.json()) as any).kind, "talk");
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n, messagesAfterFirst);
    assert.equal(Number((getDb().prepare("SELECT photos FROM plan_usage WHERE user_id = ? AND day = ?").get(user.uid, day) as { photos?: number } | undefined)?.photos || 0), usageAfterFirst);
    const packRow = getDb().prepare("SELECT photos_used, talks_used FROM trial_packs WHERE id = ?").get(pack.id) as { photos_used: number; talks_used: number };
    assert.equal(packRow.photos_used, 1);
    assert.equal(packRow.talks_used, 1);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM ai_turn_charges WHERE user_id = ? AND status = 'pending'").get(user.uid) as { n: number }).n, 0);
  } finally {
    await app.close();
    closeDb();
  }
});

test("exhausted trial pack still allows history, manual edits, media, share, delete and memories", async () => {
  const app = await startApp(async () => ({ reply: "陪你聊聊。" }));
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-non-ai");
    await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 1, costCapYuan: 0.5,
    });
    const day = shanghaiYmd();
    const photo = await uploadPhoto(app.base, user.token);
    resetRateLimitBuckets();
    const first = await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "今天练了卧推", [photo], day));
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as any;
    const sourceMessageId = firstBody.messages[0].id as number;

    const draftSave = await journalRequest(app.base, user.token, "/draft", {
      ...turnBody(randomUUID(), "", [photo], day),
      businessDate: day,
      markdown: "# 手写草稿\n\n先记一笔",
      title: "手写草稿",
      sourceMessageIds: [String(sourceMessageId)],
    }, "PUT");
    assert.equal(draftSave.status, 200);
    const draft = (await draftSave.json()).draft;

    const docSave = await journalRequest(app.base, user.token, "/documents", {
      ...turnBody(randomUUID(), "", [photo], day),
      businessDate: day,
      expectedRevision: 0,
      draftRevision: draft.revision,
      markdown: "# 手写正式\n\n记一笔",
      title: "手写正式",
      sourceMessageIds: [String(sourceMessageId)],
      photoRefs: [photo],
    });
    assert.equal(docSave.status, 201);
    const doc = (await docSave.json()) as any;

    resetRateLimitBuckets();
    const blockedOp = randomUUID();
    const blocked = await journalRequest(app.base, user.token, "/turn", turnBody(blockedOp, "再聊聊", [], day));
    assert.equal(blocked.status, 403);
    const blockedBody = (await blocked.json()) as any;
    assert.equal(blockedBody.error, "plan_limit");
    assert.equal(blockedBody.kind, "talk");

    assert.equal((await journalRequest(app.base, user.token, "/messages?threadId=" + day)).status, 200);
    const docsRes = await journalRequest(app.base, user.token, "/documents");
    assert.equal(docsRes.status, 200);
    assert.equal(((await docsRes.json()) as any).documents.length, 1);
    assert.equal((await journalRequest(app.base, user.token, "/media/" + photo)).status, 200);

    const manualDraft = await journalRequest(app.base, user.token, "/draft", {
      ...turnBody(randomUUID(), "", [photo], day),
      businessDate: day,
      expectedRevision: 1,
      draftRevision: 0,
      markdown: "# 手写草稿二\n\n继续改",
      title: "手写草稿二",
      sourceMessageIds: [String(sourceMessageId)],
      photoRefs: [photo],
    }, "PUT");
    assert.equal(manualDraft.status, 200);
    const draftTwo = (await manualDraft.json()).draft;

    const manualDoc = await journalRequest(app.base, user.token, "/documents/" + doc.id, {
      ...turnBody(randomUUID(), "", [photo], day),
      businessDate: day,
      expectedRevision: 1,
      draftRevision: draftTwo.revision,
      markdown: "# 手写正式二\n\n改好了",
      title: "手写正式二",
      sourceMessageIds: [String(sourceMessageId)],
      photoRefs: [photo],
    }, "PUT");
    assert.equal(manualDoc.status, 200);
    assert.equal(((await manualDoc.json()) as any).markdown, "# 手写正式二\n\n改好了");

    const uploaded = await uploadPhoto(app.base, user.token);
    assert.equal((await journalRequest(app.base, user.token, "/media/" + uploaded)).status, 200);
    assert.equal((await journalRequest(app.base, user.token, `/documents/${doc.id}/share?revision=2&layout=hero`)).status, 200);
    assert.equal((await journalRequest(app.base, user.token, "/memories", { sourceMessageId, content: "今天练了卧推" })).status, 200);
    const memories = await journalRequest(app.base, user.token, "/memories");
    assert.equal(memories.status, 200);
    const memoryList = ((await memories.json()) as any).memories as any[];
    assert.equal(memoryList.length, 1);
    assert.equal((await journalRequest(app.base, user.token, "/memories/" + memoryList[0].id, undefined, "DELETE")).status, 200);
    assert.equal((await journalRequest(app.base, user.token, "/media/" + uploaded, undefined, "DELETE")).status, 200);

    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ? AND operation_id = ?").get(user.uid, blockedOp) as { n: number }).n, 0);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM ai_turn_charges WHERE user_id = ? AND status = 'pending'").get(user.uid) as { n: number }).n, 0);
  } finally {
    await app.close();
    closeDb();
  }
});

test("same user concurrent turns only allow one pending request and return 409 for the second", async () => {
  let releaseModel: (() => void) | undefined;
  let modelStartedResolve: (() => void) | undefined;
  const modelStarted = new Promise<void>((resolve) => { modelStartedResolve = resolve; });
  const modelGate = new Promise<void>((resolve) => { releaseModel = resolve; });
  const app = await startApp(async () => {
    modelStartedResolve?.();
    await modelGate;
    return { reply: "慢慢来。" };
  });
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-concurrency");
    await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 5, costCapYuan: 0.5,
    });
    const day = shanghaiYmd();
    resetRateLimitBuckets();
    const firstPromise = journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "第一段会话", [], day));
    await modelStarted;
    const second = await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "另一段会话", [], "2026-12-17"));
    assert.equal(second.status, 409);
    releaseModel?.();
    assert.equal((await firstPromise).status, 200);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n, 2);
    const charges = getDb().prepare("SELECT status, outcome, charged_nanos FROM ai_turn_charges WHERE user_id = ?").all(user.uid) as { status: string; outcome: string; charged_nanos: number }[];
    assert.equal(charges.length, 1);
    assert.equal(charges[0].status, "settled");
    assert.equal(charges[0].outcome, "ok");
    assert.ok(charges[0].charged_nanos > 0);
    assert.equal((getDb().prepare("SELECT talks_used FROM trial_packs WHERE user_id = ? ORDER BY id LIMIT 1").get(user.uid) as { talks_used: number }).talks_used, 1);
  } finally {
    releaseModel?.();
    await app.close();
    closeDb();
  }
});

test("stale pending charge settles as abandoned at reserved_nanos on next reservation", async () => {
  const app = await startApp(async () => ({ reply: "续上了。" }));
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-stale-pending");
    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 5, costCapYuan: 0.5,
    });
    const pack = ((await grant.json()) as any).pack;
    const day = shanghaiYmd();
    const staleCreated = new Date(Date.now() - 6 * 60_000).toISOString();
    const inserted = getDb().prepare(
      `INSERT INTO ai_turn_charges
       (user_id, operation_id, thread_id, day, model, plan, trial_pack_id, status, reserved_nanos,
        charged_nanos, input_tokens, cached_input_tokens, output_tokens, outcome, created_at, settled_at)
       VALUES (?, 'stale-op', ?, ?, 'deepseek-flash', 'daily', ?, 'pending', 1234567, 0, 0, 0, 0, '', ?, NULL)`
    ).run(user.uid, day, day, pack.id, staleCreated);
    const staleId = inserted.lastInsertRowid as number;
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "新的一轮", [], day))).status, 200);
    const staleRow = getDb().prepare("SELECT status, charged_nanos, outcome, settled_at FROM ai_turn_charges WHERE id = ?").get(staleId) as { status: string; charged_nanos: number; outcome: string; settled_at: string | null };
    assert.equal(staleRow.status, "settled");
    assert.equal(staleRow.charged_nanos, 1234567);
    assert.equal(staleRow.outcome, "abandoned");
    assert.ok(staleRow.settled_at);
    const packRow = getDb().prepare("SELECT talks_used, cost_used_nanos FROM trial_packs WHERE id = ?").get(pack.id) as { talks_used: number; cost_used_nanos: number };
    assert.equal(packRow.talks_used, 1);
    assert.ok(packRow.cost_used_nanos > 1234567);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM ai_turn_charges WHERE user_id = ? AND status = 'pending'").get(user.uid) as { n: number }).n, 0);
  } finally {
    await app.close();
    closeDb();
  }
});

test("start failure before the model releases the user lock so the next turn can proceed", async () => {
  const app = await startApp(async () => ({ reply: "收到。" }));
  try {
    const user = await login(app.base, "trial-release-lock");
    const day = shanghaiYmd();
    resetRateLimitBuckets();
    const conflict = await journalRequest(app.base, user.token, "/turn", {
      ...turnBody(randomUUID(), "版本不对", [], day),
      expectedRevision: 99,
    });
    assert.equal(conflict.status, 409);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n, 0);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM ai_turn_charges WHERE user_id = ? AND status = 'pending'").get(user.uid) as { n: number }).n, 0);
    resetRateLimitBuckets();
    assert.equal((await journalRequest(app.base, user.token, "/turn", turnBody(randomUUID(), "重新开始", [], day))).status, 200);
  } finally {
    await app.close();
    closeDb();
  }
});

test("admin can create a campaign template and grant it immediately with remaining quota", async () => {
  const app = await startApp();
  try {
    const created = await adminRequest(app.base, "/trial-pack-templates", "POST", {
      name: "元旦活动",
      note: "元旦活动",
      validDays: 3,
      photoQuota: 4,
      talkQuota: 2,
      costCapYuan: 0.2,
    });
    assert.equal(created.status, 201);
    const template = ((await created.json()) as any).template;
    assert.equal(template.name, "元旦活动");
    const listed = await adminRequest(app.base, "/trial-pack-templates");
    assert.equal(listed.status, 200);
    assert.ok(((await listed.json()) as any).items.some((item: { id: number }) => item.id === template.id));

    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-campaign-grant");
    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      templateId: template.id,
      note: "元旦活动",
    });
    assert.equal(grant.status, 200);
    const pack = ((await grant.json()) as any).pack;
    assert.equal(pack.note, "元旦活动");
    assert.equal(pack.photoQuota, 4);
    assert.equal(pack.talkQuota, 2);
    assert.equal(pack.costCapNanos, 200_000_000);
    assert.equal(pack.photosRemaining, 4);
    assert.equal(pack.talksRemaining, 2);
    assert.equal(pack.status, "active");
  } finally {
    await app.close();
    closeDb();
  }
});

test("failed model turn settles once and same-operation retry does not consume extra talks", async () => {
  let calls = 0;
  const app = await startApp(async () => {
    calls += 1;
    if (calls === 1) {
      const error = new Error("provider down") as Error & { usage?: { inputTokens: number; outputTokens: number } };
      error.usage = { inputTokens: 100, outputTokens: 20 };
      throw error;
    }
    return { reply: "重试成功。", usage: { inputTokens: 80, outputTokens: 10 } };
  });
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-retry-settle");
    await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 2, photoQuota: 5, talkQuota: 5, costCapYuan: 0.5,
    });
    const day = shanghaiYmd();
    const op = randomUUID();
    resetRateLimitBuckets();
    const first = await journalRequest(app.base, user.token, "/turn", turnBody(op, "先失败", [], day));
    assert.equal(first.status, 502);
    const afterFail = getDb()
      .prepare("SELECT talks_used FROM trial_packs WHERE user_id = ?")
      .get(user.uid) as { talks_used: number };
    assert.equal(afterFail.talks_used, 1);
    const failedCharge = getDb()
      .prepare("SELECT status, outcome, input_tokens, output_tokens FROM ai_turn_charges WHERE user_id = ? ORDER BY id")
      .all(user.uid) as { status: string; outcome: string; input_tokens: number; output_tokens: number }[];
    assert.equal(failedCharge.length, 1);
    assert.equal(failedCharge[0].status, "settled");
    assert.equal(failedCharge[0].input_tokens, 100);
    assert.equal(failedCharge[0].output_tokens, 20);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ? AND role = 'user'").get(user.uid) as { n: number }).n, 1);

    resetRateLimitBuckets();
    const retry = await journalRequest(app.base, user.token, "/turn", turnBody(op, "先失败", [], day));
    assert.equal(retry.status, 200);
    const afterRetry = getDb()
      .prepare("SELECT talks_used FROM trial_packs WHERE user_id = ?")
      .get(user.uid) as { talks_used: number };
    assert.equal(afterRetry.talks_used, 1);
    const charges = getDb()
      .prepare("SELECT status FROM ai_turn_charges WHERE user_id = ? ORDER BY id")
      .all(user.uid) as { status: string }[];
    assert.equal(charges.length, 2);
    assert.ok(charges.every((row) => row.status === "settled"));

    resetRateLimitBuckets();
    const replay = await journalRequest(app.base, user.token, "/turn", turnBody(op, "先失败", [], day));
    assert.equal(replay.status, 200);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM ai_turn_charges WHERE user_id = ?").get(user.uid) as { n: number }).n, 2);
  } finally {
    await app.close();
    closeDb();
  }
});

test("ndjson trial block returns plan_limit message before any stream delta", async () => {
  const app = await startApp(async () => ({ reply: "不应被调用。" }));
  try {
    await adminRequest(app.base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
    const user = await login(app.base, "trial-ndjson-block");
    const day = shanghaiYmd();
    resetRateLimitBuckets();
    const blocked = await fetch(`${app.base}/api/journal/turn`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.token}`,
        "Content-Type": "application/json",
        Accept: "application/x-ndjson",
      },
      body: JSON.stringify(turnBody(randomUUID(), "你好", [], day)),
    });
    assert.equal(blocked.status, 403);
    const body = (await blocked.json()) as { error: string; kind: string; message: string };
    assert.equal(body.error, "plan_limit");
    assert.equal(body.kind, "trial");
    assert.match(body.message, /体验包/);
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ?").get(user.uid) as { n: number }).n, 0);
  } finally {
    await app.close();
    closeDb();
  }
});
