/** 管理后台运营闭环：模板、已发放包、反馈三态、备份、总览与用户检索。 */
const ADMIN = "ops-loop-admin";
process.env.MOCK_WX = "1";
process.env.ADMIN_TOKEN = ADMIN;

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb } from "../src/db";
import { config } from "../src/config";
import { resolveEntitlement } from "../src/billing/entitlements";
import { resetTrialPackConfigForTests } from "../src/billing/trial-packs";
import { resetUserLocksForTests } from "../src/billing/concurrency";
import { resetRateLimitBuckets } from "../src/rate-limit";
import { shanghaiYmd } from "../src/admin-time";
import { verifyBackupFile } from "../src/backup";
import type { JournalModel } from "../src/journal-model";
import request from "./request";

type AppHandle = { base: string; close: () => Promise<void> };

/** 清计费与用户相关表，恢复默认体验包配置。 */
function resetBillingTables(): void {
  const db = getDb();
  db.exec("DELETE FROM ai_turn_charges;");
  db.exec("DELETE FROM trial_packs;");
  db.exec("DELETE FROM plan_usage;");
  db.exec("DELETE FROM user_plans;");
  db.exec("DELETE FROM feedback;");
  db.exec("DELETE FROM users;");
  db.exec("DELETE FROM plan_tier_limits;");
  db.exec("DELETE FROM trial_pack_templates;");
  resetTrialPackConfigForTests();
  resetUserLocksForTests();
}

/** 启动隔离端口上的测试应用；日记回合可注入固定模型。 */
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

/** mock 登录，返回用户 token 与 uid。 */
async function login(base: string, code: string): Promise<{ token: string; uid: number }> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as { token: string; uid: number };
}

/** 带管理口令的后台请求；body 缺省时不发 JSON。 */
async function adminRequest(
  base: string,
  pathName: string,
  method = "GET",
  body?: object
): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${ADMIN}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${base}/api/admin${pathName}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** 关闭新用户自动发放，便于构造无体验包用户。 */
async function disableAutoGrant(base: string): Promise<void> {
  const res = await adminRequest(base, "/trial-pack-config", "PUT", { autoGrantNewUser: false });
  assert.equal(res.status, 200);
}

/** 创建一条活动模板，返回模板对象。 */
async function createTemplate(
  base: string,
  name: string,
  extra: Record<string, unknown> = {}
): Promise<any> {
  const res = await adminRequest(base, "/trial-pack-templates", "POST", {
    name,
    note: name,
    validDays: 4,
    photoQuota: 3,
    talkQuota: 2,
    costCapYuan: 0.2,
    ...extra,
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as any;
  return body.template ?? body;
}

test("trial pack templates support create, patch, disable, enable and delete", async () => {
  const app = await startApp();
  try {
    const created = await createTemplate(app.base, "春节活动");
    assert.equal(created.name, "春节活动");
    assert.equal(created.enabled, true);
    assert.equal(created.photoQuota, 3);

    const listed = await adminRequest(app.base, "/trial-pack-templates");
    assert.equal(listed.status, 200);
    const listBody = (await listed.json()) as any;
    assert.ok(listBody.items.some((item: { id: number }) => item.id === created.id));

    const patched = await adminRequest(app.base, `/trial-pack-templates/${created.id}`, "PATCH", {
      name: "春节活动改",
      photoQuota: 6,
      talkQuota: 5,
      validDays: 8,
      costCapYuan: 0.3,
    });
    assert.equal(patched.status, 200);
    const edited = ((await patched.json()) as any).template;
    assert.equal(edited.name, "春节活动改");
    assert.equal(edited.photoQuota, 6);
    assert.equal(edited.talkQuota, 5);
    assert.equal(edited.validDays, 8);
    assert.equal(edited.costCapNanos, 300_000_000);

    const disabled = await adminRequest(app.base, `/trial-pack-templates/${created.id}`, "PATCH", {
      enabled: false,
    });
    assert.equal(disabled.status, 200);
    assert.equal(((await disabled.json()) as any).template.enabled, false);

    await disableAutoGrant(app.base);
    const user = await login(app.base, "ops-tpl-grant");
    const blocked = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      templateId: created.id,
    });
    assert.equal(blocked.status, 400);

    const enabled = await adminRequest(app.base, `/trial-pack-templates/${created.id}`, "PATCH", {
      enabled: true,
    });
    assert.equal(enabled.status, 200);
    assert.equal(((await enabled.json()) as any).template.enabled, true);

    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      templateId: created.id,
    });
    assert.equal(grant.status, 200);
    const pack = ((await grant.json()) as any).pack;
    assert.equal(pack.templateId, created.id);
    assert.equal(pack.templateName, "春节活动改");
    assert.equal(pack.photoQuota, 6);

    const deleted = await adminRequest(app.base, `/trial-pack-templates/${created.id}`, "DELETE");
    assert.equal(deleted.status, 200);
    assert.equal(((await deleted.json()) as any).ok, true);

    const packRow = getDb()
      .prepare("SELECT id, template_id, template_name FROM trial_packs WHERE id = ?")
      .get(pack.id) as { id: number; template_id: number | null; template_name: string | null };
    assert.equal(packRow.id, pack.id);
    assert.equal(packRow.template_id, null);
    assert.equal(packRow.template_name, "春节活动改");

    const listedPacks = await adminRequest(app.base, `/users/${user.uid}/trial-packs`);
    assert.equal(listedPacks.status, 200);
    const packItems = ((await listedPacks.json()) as any).items as any[];
    const kept = packItems.find((item) => item.id === pack.id);
    assert.ok(kept);
    assert.equal(kept.templateId, null);
    assert.equal(kept.templateName, "春节活动改");

    assert.equal((await adminRequest(app.base, `/trial-pack-templates/${created.id}`, "DELETE")).status, 404);
    assert.equal((await adminRequest(app.base, "/trial-pack-templates/999999", "PATCH", { name: "无" })).status, 404);
  } finally {
    await app.close();
    closeDb();
  }
});

test("granted trial packs can be listed globally and per user with filters", async () => {
  const app = await startApp();
  try {
    await disableAutoGrant(app.base);
    const template = await createTemplate(app.base, "检索模板");
    const alice = await login(app.base, "ops-pack-alice");
    const bob = await login(app.base, "ops-pack-bob");
    getDb().prepare("UPDATE users SET nickname = ? WHERE id = ?").run("检索用户甲", alice.uid);
    getDb().prepare("UPDATE users SET nickname = ? WHERE id = ?").run("检索用户乙", bob.uid);

    const aliceGrant = await adminRequest(app.base, `/users/${alice.uid}/trial-packs`, "POST", {
      templateId: template.id,
      note: "甲模板包",
    });
    assert.equal(aliceGrant.status, 200);
    const alicePack = ((await aliceGrant.json()) as any).pack;

    const bobGrant = await adminRequest(app.base, `/users/${bob.uid}/trial-packs`, "POST", {
      validDays: 3,
      photoQuota: 2,
      talkQuota: 2,
      costCapYuan: 0.1,
      note: "乙手动包",
    });
    assert.equal(bobGrant.status, 200);
    const bobPack = ((await bobGrant.json()) as any).pack;
    getDb()
      .prepare("UPDATE trial_packs SET talks_used = talk_quota WHERE id = ?")
      .run(bobPack.id);

    const globalList = await adminRequest(app.base, "/trial-packs");
    assert.equal(globalList.status, 200);
    const globalBody = (await globalList.json()) as any;
    assert.equal(typeof globalBody.total, "number");
    assert.ok(Array.isArray(globalBody.items));
    assert.ok(globalBody.counts);
    assert.equal(globalBody.counts.all, 2);
    assert.equal(globalBody.total, 2);

    const byStatus = await adminRequest(app.base, "/trial-packs?status=exhausted");
    assert.equal(byStatus.status, 200);
    const exhausted = (await byStatus.json()) as any;
    assert.equal(exhausted.total, 1);
    assert.equal(exhausted.items[0].id, bobPack.id);
    assert.equal(exhausted.items[0].status, "exhausted");

    const byNick = await adminRequest(app.base, `/trial-packs?q=${encodeURIComponent("检索用户甲")}`);
    assert.equal(byNick.status, 200);
    const nickBody = (await byNick.json()) as any;
    assert.equal(nickBody.total, 1);
    assert.equal(nickBody.items[0].userId, alice.uid);

    const byId = await adminRequest(app.base, `/trial-packs?q=${alice.uid}`);
    assert.equal(byId.status, 200);
    const idBody = (await byId.json()) as any;
    assert.ok(idBody.items.some((item: { userId: number }) => item.userId === alice.uid));

    const byTemplate = await adminRequest(app.base, `/trial-packs?templateId=${template.id}`);
    assert.equal(byTemplate.status, 200);
    const tplBody = (await byTemplate.json()) as any;
    assert.equal(tplBody.total, 1);
    assert.equal(tplBody.items[0].id, alicePack.id);
    assert.equal(tplBody.items[0].templateId, template.id);

    const byUser = await adminRequest(app.base, `/trial-packs?userId=${alice.uid}`);
    assert.equal(byUser.status, 200);
    const userBody = (await byUser.json()) as any;
    assert.equal(userBody.userId, alice.uid);
    assert.equal(userBody.total, 1);
    assert.equal(userBody.activeCount, 1);
    assert.deepEqual(userBody.items, userBody.packs);
    assert.equal(userBody.items[0].templateId, template.id);
    assert.equal(userBody.items[0].templateName, "检索模板");
    assert.equal(userBody.items[0].status, "active");
    assert.equal("revokedAt" in userBody.items[0], true);
  } finally {
    await app.close();
    closeDb();
  }
});

test("GET /trial-packs?expiring=1 returns only soon-expiring active packs", async () => {
  const app = await startApp();
  try {
    await disableAutoGrant(app.base);
    const soonUser = await login(app.base, "ops-expiring-soon");
    const laterUser = await login(app.base, "ops-expiring-later");
    const soonGrant = await adminRequest(app.base, `/users/${soonUser.uid}/trial-packs`, "POST", {
      validDays: 2,
      photoQuota: 3,
      talkQuota: 3,
      costCapYuan: 0.2,
      note: "两天内到期",
    });
    assert.equal(soonGrant.status, 200);
    const soonPack = ((await soonGrant.json()) as any).pack;
    const laterGrant = await adminRequest(app.base, `/users/${laterUser.uid}/trial-packs`, "POST", {
      validDays: 10,
      photoQuota: 3,
      talkQuota: 3,
      costCapYuan: 0.2,
      note: "十天后到期",
    });
    assert.equal(laterGrant.status, 200);
    const laterPack = ((await laterGrant.json()) as any).pack;

    const expiring = await adminRequest(app.base, "/trial-packs?expiring=1");
    assert.equal(expiring.status, 200);
    const expiringBody = (await expiring.json()) as any;
    assert.equal(expiringBody.total, 1);
    assert.equal(expiringBody.items.length, 1);
    assert.equal(expiringBody.items[0].id, soonPack.id);
    assert.equal(expiringBody.items[0].status, "active");
    assert.notEqual(expiringBody.items[0].id, laterPack.id);

    const all = await adminRequest(app.base, "/trial-packs");
    assert.equal(all.status, 200);
    const allBody = (await all.json()) as any;
    assert.equal(allBody.total, 2);
    const ids = (allBody.items as { id: number }[]).map((item) => item.id).sort((a, b) => a - b);
    assert.deepEqual(ids, [soonPack.id, laterPack.id].sort((a, b) => a - b));

    const invalid = await adminRequest(app.base, "/trial-packs?expiring=maybe");
    assert.equal(invalid.status, 400);

    const noToken = await fetch(`${app.base}/api/admin/trial-packs?expiring=1`);
    assert.equal(noToken.status, 401);
  } finally {
    await app.close();
    closeDb();
  }
});

test("revoke trial pack blocks entitlement and is idempotent", async () => {
  const app = await startApp();
  try {
    await disableAutoGrant(app.base);
    const user = await login(app.base, "ops-revoke-user");
    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 3,
      photoQuota: 5,
      talkQuota: 5,
      costCapYuan: 0.5,
      note: "待撤销",
    });
    assert.equal(grant.status, 200);
    const pack = ((await grant.json()) as any).pack;
    assert.equal(resolveEntitlement(user.uid).kind, "trial");

    const day = shanghaiYmd();
    resetRateLimitBuckets();
    const firstTurn = await fetch(`${app.base}/api/journal/turn`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        threadId: day,
        expectedRevision: 0,
        draftRevision: 0,
        operationId: randomUUID(),
        content: "撤销前还能聊",
        photoRefs: [],
      }),
    });
    assert.equal(firstTurn.status, 200);

    const revoked = await adminRequest(app.base, `/trial-packs/${pack.id}/revoke`, "POST", {
      reason: "运营撤销",
    });
    assert.equal(revoked.status, 200);
    const revokedBody = (await revoked.json()) as any;
    assert.equal(revokedBody.ok, true);
    assert.equal(revokedBody.alreadyRevoked, false);
    assert.equal(revokedBody.pack.status, "revoked");
    assert.equal(revokedBody.pack.revokedReason, "运营撤销");

    const listed = await adminRequest(app.base, `/users/${user.uid}/trial-packs`);
    const items = ((await listed.json()) as any).items as any[];
    assert.equal(items.find((item) => item.id === pack.id)?.status, "revoked");
    assert.equal(resolveEntitlement(user.uid).kind, "none");

    resetRateLimitBuckets();
    const blocked = await fetch(`${app.base}/api/journal/turn`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        threadId: day,
        expectedRevision: 1,
        draftRevision: 0,
        operationId: randomUUID(),
        content: "撤销后应拦截",
        photoRefs: [],
      }),
    });
    assert.equal(blocked.status, 403);
    const blockedBody = (await blocked.json()) as any;
    assert.equal(blockedBody.error, "plan_limit");

    const again = await adminRequest(app.base, `/trial-packs/${pack.id}/revoke`, "POST", {});
    assert.equal(again.status, 200);
    const againBody = (await again.json()) as any;
    assert.equal(againBody.alreadyRevoked, true);
    assert.equal(againBody.pack.status, "revoked");

    assert.equal((await adminRequest(app.base, "/trial-packs/999999/revoke", "POST", {})).status, 404);
    const noToken = await fetch(`${app.base}/api/admin/trial-packs/${pack.id}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(noToken.status, 401);
  } finally {
    await app.close();
    closeDb();
  }
});

test("hard delete trial pack nulls ledger pack id and keeps charge row", async () => {
  const app = await startApp();
  try {
    await disableAutoGrant(app.base);
    const user = await login(app.base, "ops-delete-pack");
    const grant = await adminRequest(app.base, `/users/${user.uid}/trial-packs`, "POST", {
      validDays: 3,
      photoQuota: 5,
      talkQuota: 5,
      costCapYuan: 0.5,
    });
    const pack = ((await grant.json()) as any).pack;
    const day = shanghaiYmd();
    const inserted = getDb()
      .prepare(
        `INSERT INTO ai_turn_charges
         (user_id, operation_id, thread_id, day, model, plan, trial_pack_id, status, reserved_nanos,
          charged_nanos, input_tokens, cached_input_tokens, output_tokens, outcome, created_at, settled_at)
         VALUES (?, ?, ?, ?, 'deepseek-flash', 'daily', ?, 'settled', 1000, 800, 10, 0, 4, 'ok', ?, ?)`
      )
      .run(user.uid, randomUUID(), day, day, pack.id, new Date().toISOString(), new Date().toISOString());
    const chargeId = Number(inserted.lastInsertRowid);

    const deleted = await adminRequest(app.base, `/trial-packs/${pack.id}`, "DELETE");
    assert.equal(deleted.status, 200);
    assert.equal(((await deleted.json()) as any).ok, true);
    assert.equal(getDb().prepare("SELECT id FROM trial_packs WHERE id = ?").get(pack.id), undefined);

    const charge = getDb()
      .prepare("SELECT id, trial_pack_id, charged_nanos FROM ai_turn_charges WHERE id = ?")
      .get(chargeId) as { id: number; trial_pack_id: number | null; charged_nanos: number };
    assert.equal(charge.id, chargeId);
    assert.equal(charge.trial_pack_id, null);
    assert.equal(charge.charged_nanos, 800);

    assert.equal((await adminRequest(app.base, "/trial-packs/999999", "DELETE")).status, 404);
    const noToken = await fetch(`${app.base}/api/admin/trial-packs/${pack.id}`, { method: "DELETE" });
    assert.equal(noToken.status, 401);
  } finally {
    await app.close();
    closeDb();
  }
});

test("feedback supports processing, done alias and unknown pending display", async () => {
  const app = await startApp();
  try {
    const loginRes = await login(app.base, "ops-feedback-user");
    const created = await fetch(`${app.base}/api/feedback`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${loginRes.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ type: "bug", content: "按钮点不动", contact: "wx_ops" }),
    });
    assert.equal(created.status, 201);
    const id = ((await created.json()) as { id: number }).id;

    const processing = await adminRequest(app.base, `/feedback/${id}`, "PATCH", {
      status: "processing",
      note: "跟进中",
    });
    assert.equal(processing.status, 200);
    assert.equal(((await processing.json()) as any).item.status, "processing");

    const filtered = await adminRequest(app.base, "/feedback?status=processing");
    assert.equal(filtered.status, 200);
    const filteredBody = (await filtered.json()) as any;
    assert.equal(filteredBody.total, 1);
    assert.equal(filteredBody.items[0].status, "processing");
    assert.equal(filteredBody.items[0].note, "跟进中");

    const detail = await adminRequest(app.base, `/feedback/${id}`);
    assert.equal(detail.status, 200);
    const detailBody = (await detail.json()) as any;
    assert.equal(detailBody.id, id);
    assert.equal(detailBody.status, "processing");
    assert.equal(detailBody.note, "跟进中");
    assert.equal(detailBody.content, "按钮点不动");

    const done = await adminRequest(app.base, `/feedback/${id}`, "PATCH", {
      status: "done",
      note: "已回复",
    });
    assert.equal(done.status, 200);
    assert.equal(((await done.json()) as any).item.status, "done");
    const doneListed = await adminRequest(app.base, "/feedback?status=done");
    assert.equal(((await doneListed.json()) as any).items[0].status, "done");

    getDb().prepare("UPDATE feedback SET status = 'resolved', note = ? WHERE id = ?").run("旧已解决", id);
    const resolvedDetail = await adminRequest(app.base, `/feedback/${id}`);
    assert.equal(((await resolvedDetail.json()) as any).status, "done");
    const resolvedListed = await adminRequest(app.base, "/feedback?status=done");
    assert.equal(((await resolvedListed.json()) as any).items[0].status, "done");

    const pendingCreated = await fetch(`${app.base}/api/feedback`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${loginRes.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ type: "other", content: "旧待处理", contact: "" }),
    });
    const pendingId = ((await pendingCreated.json()) as { id: number }).id;
    getDb().prepare("UPDATE feedback SET status = 'weird-old' WHERE id = ?").run(pendingId);
    const unknownDetail = await adminRequest(app.base, `/feedback/${pendingId}`);
    assert.equal(((await unknownDetail.json()) as any).status, "pending");
    const pendingListed = await adminRequest(app.base, "/feedback?status=all");
    const pendingItem = ((await pendingListed.json()) as any).items.find(
      (item: { id: number }) => item.id === pendingId
    );
    assert.equal(pendingItem.status, "pending");

    const noTokenList = await fetch(`${app.base}/api/admin/feedback/${id}`);
    assert.equal(noTokenList.status, 401);
    const noTokenPatch = await fetch(`${app.base}/api/admin/feedback/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "processing" }),
    });
    assert.equal(noTokenPatch.status, 401);
  } finally {
    await app.close();
    closeDb();
  }
});

test("admin backup lists and creates files in isolated backup dir", async () => {
  const app = await startApp();
  try {
    const backupDir = path.normalize(config.dbBackupDir);
    const repoDataBackups = path.normalize(path.resolve(process.cwd(), "data", "backups"));
    assert.notStrictEqual(backupDir, repoDataBackups);
    assert.equal(backupDir.startsWith(repoDataBackups + path.sep), false);
    assert.ok(
      backupDir.includes("tiezi-test-") || backupDir.startsWith(os.tmpdir()),
      `expected isolated backup dir, got ${backupDir}`
    );

    fs.mkdirSync(backupDir, { recursive: true });
    const listedName = "tiezi-20250101-000000.db";
    fs.writeFileSync(path.join(backupDir, listedName), "dummy-backup");

    const listed = await adminRequest(app.base, "/backup");
    assert.equal(listed.status, 200);
    const listBody = (await listed.json()) as any;
    assert.equal(path.normalize(listBody.dir), backupDir);
    assert.ok(Array.isArray(listBody.files));
    assert.ok(listBody.files.some((file: { name: string }) => file.name === listedName));

    const created = await adminRequest(app.base, "/backup", "POST", {});
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as any;
    assert.equal(createdBody.ok, true);
    assert.equal(createdBody.verified, true);
    assert.match(String(createdBody.file), /^tiezi-\d{8}-\d{6}\.db$/);
    const createdPath = path.join(backupDir, createdBody.file);
    assert.equal(fs.existsSync(createdPath), true);
    assert.equal(verifyBackupFile(createdPath), true);
    assert.equal(createdPath.startsWith(repoDataBackups), false);

    const after = await adminRequest(app.base, "/backup");
    const afterBody = (await after.json()) as any;
    assert.ok(afterBody.files.some((file: { name: string }) => file.name === createdBody.file));

    const noGet = await fetch(`${app.base}/api/admin/backup`);
    assert.equal(noGet.status, 401);
    const noPost = await fetch(`${app.base}/api/admin/backup`, { method: "POST" });
    assert.equal(noPost.status, 401);
  } finally {
    await app.close();
    closeDb();
  }
});

test("overview includes ops cards and keeps legacy fields", async () => {
  const app = await startApp();
  try {
    await login(app.base, "ops-overview-user");
    const res = await adminRequest(app.base, "/overview?range=7");
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(typeof body.cards.userCount, "number");
    assert.equal(typeof body.cards.entryCount, "number");
    assert.equal(typeof body.cards.todayEntries, "number");
    assert.equal(typeof body.cards.pendingFeedback, "number");
    assert.equal("dau" in body.cards, true);
    assert.equal(typeof body.cards.activeUsers, "number");
    assert.equal(typeof body.cards.activeTrialPacks, "number");
    assert.equal(typeof body.cards.paidEntitlements, "number");
    assert.equal(typeof body.cards.aiCost7dYuan, "number");
    assert.equal(typeof body.cards.aiCost30dYuan, "number");
    assert.ok(body.alerts);
    assert.ok(Array.isArray(body.alerts.expiringPacks));
    assert.ok(Array.isArray(body.alerts.exhaustedPacks));
    assert.ok(Array.isArray(body.alerts.highCost));
    assert.ok(body.trend);
    assert.equal(body.cards.userCount, 1);
    assert.ok(body.cards.activeTrialPacks >= 1);
  } finally {
    await app.close();
    closeDb();
  }
});

test("users list searches nickname or id and filters entitlement", async () => {
  const app = await startApp();
  try {
    await disableAutoGrant(app.base);
    const trialUser = await login(app.base, "ops-user-trial");
    const noneUser = await login(app.base, "ops-user-none");
    const ownUser = await login(app.base, "ops-user-own");
    const trainUser = await login(app.base, "ops-user-train");
    getDb().prepare("UPDATE users SET nickname = ? WHERE id = ?").run("检索昵称铁子", trialUser.uid);
    await adminRequest(app.base, `/users/${trialUser.uid}/trial-packs`, "POST", {
      validDays: 3,
      photoQuota: 4,
      talkQuota: 4,
      costCapYuan: 0.2,
    });
    const ownPlan = await adminRequest(app.base, `/users/${ownUser.uid}/plan`, "PATCH", { plan: "own" });
    assert.equal(ownPlan.status, 200);
    const trainPlan = await adminRequest(app.base, `/users/${trainUser.uid}/plan`, "PATCH", {
      plan: "train",
    });
    assert.equal(trainPlan.status, 200);

    const byNick = await adminRequest(app.base, `/users?q=${encodeURIComponent("检索昵称铁子")}`);
    assert.equal(byNick.status, 200);
    const nickBody = (await byNick.json()) as any;
    assert.equal(nickBody.total, 1);
    assert.equal(nickBody.items[0].id, trialUser.uid);

    const byId = await adminRequest(app.base, `/users?q=${noneUser.uid}`);
    assert.equal(byId.status, 200);
    const idBody = (await byId.json()) as any;
    assert.ok(idBody.items.some((item: { id: number }) => item.id === noneUser.uid));

    async function idsFor(kind: string): Promise<number[]> {
      const res = await adminRequest(app.base, `/users?entitlement=${kind}&limit=50`);
      assert.equal(res.status, 200);
      return ((await res.json()) as any).items.map((item: { id: number }) => item.id);
    }
    assert.ok((await idsFor("trial")).includes(trialUser.uid));
    assert.ok((await idsFor("none")).includes(noneUser.uid));
    assert.ok((await idsFor("own")).includes(ownUser.uid));
    assert.ok((await idsFor("train")).includes(trainUser.uid));

    const all = await adminRequest(app.base, "/users?limit=50");
    const allBody = (await all.json()) as any;
    const row = allBody.items.find((item: { id: number }) => item.id === trialUser.uid);
    assert.ok(row);
    assert.equal(row.entitlementKind, "trial");
    assert.equal(typeof row.remainingQuota, "object");
    assert.equal(typeof row.aiCostYuan, "number");
    assert.equal(typeof row.entryCount, "number");
    const noneRow = allBody.items.find((item: { id: number }) => item.id === noneUser.uid);
    assert.equal(noneRow.entitlementKind, "none");
  } finally {
    await app.close();
    closeDb();
  }
});

test("new admin ops endpoints return 401 without token", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = ADMIN;
  await ensureDb();
  resetBillingTables();
  const app = await createApp();
  assert.equal((await request(app).patch("/api/admin/trial-pack-templates/1").send({ name: "x" })).status, 401);
  assert.equal((await request(app).delete("/api/admin/trial-pack-templates/1")).status, 401);
  assert.equal((await request(app).get("/api/admin/trial-packs")).status, 401);
  assert.equal((await request(app).post("/api/admin/trial-packs/1/revoke").send({})).status, 401);
  assert.equal((await request(app).delete("/api/admin/trial-packs/1")).status, 401);
  assert.equal((await request(app).get("/api/admin/backup")).status, 401);
  assert.equal((await request(app).post("/api/admin/backup").send({})).status, 401);
  assert.equal((await request(app).get("/api/admin/ai-cost")).status, 401);
  assert.equal((await request(app).get("/api/admin/feedback/1")).status, 401);
  closeDb();
});
