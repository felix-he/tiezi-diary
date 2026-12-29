/** 管理端 AI 费用账本汇总精度：先用整数纳元累加再转元，消除 0.1 + 0.2 浮点误差。 */
const ADMIN = "ai-cost-precision-admin";
process.env.MOCK_WX = "1";
process.env.ADMIN_TOKEN = ADMIN;

import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/index";
import { ensureDb, getDb } from "../src/db";
import { addDaysYmd, shanghaiYmd } from "../src/admin-time";
import { resetRateLimitBuckets } from "../src/rate-limit";
import { resetTrialPackConfigForTests } from "../src/billing/trial-packs";
import { resetUserLocksForTests } from "../src/billing/concurrency";

type AppHandle = { base: string; close: () => Promise<void> };

function resetTables(): void {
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

async function startApp(): Promise<AppHandle> {
  await ensureDb();
  resetTables();
  resetRateLimitBuckets();
  const server = http.createServer(await createApp(async () => ({ reply: "收到。" })));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function login(base: string, code: string): Promise<{ uid: number }> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { uid: number };
  return { uid: body.uid };
}

test("GET /api/admin/ai-cost accumulates nanos in integer before converting to yuan", async () => {
  const app = await startApp();
  try {
    const u1 = await login(app.base, "cost-prec-u1");
    const u2 = await login(app.base, "cost-prec-u2");
    const today = shanghaiYmd();
    const yesterday = addDaysYmd(today, -1);
    const nowIso = new Date().toISOString();

    const insert = getDb().prepare(
      `INSERT INTO ai_turn_charges
        (user_id, operation_id, thread_id, day, model, plan, status, reserved_nanos, charged_nanos, input_tokens, output_tokens, image_count, created_at, settled_at)
       VALUES (?, ?, ?, ?, 'deepseek-chat', 'daily', 'settled', ?, ?, 100, 50, 1, ?, ?)`
    );
    // 0.1 元 + 0.2 元：若按浮点直接相加会得到 0.30000000000000004
    insert.run(u1.uid, "op-1", today, today, 100_000_000, 100_000_000, nowIso, nowIso);
    insert.run(u2.uid, "op-2", yesterday, yesterday, 200_000_000, 200_000_000, nowIso, nowIso);

    const headers = { Authorization: `Bearer ${ADMIN}` };

    const dayRes = await fetch(`${app.base}/api/admin/ai-cost?range=7&group=day`, { headers });
    assert.equal(dayRes.status, 200);
    const dayBody = (await dayRes.json()) as {
      totalYuan: number;
      costYuan: number;
      items: { day: string; costNanos: number; costYuan: number }[];
    };
    assert.equal(dayBody.items.length, 2);
    assert.equal(dayBody.totalYuan, 0.3);
    assert.equal(dayBody.costYuan, 0.3);
    assert.equal(String(dayBody.totalYuan), "0.3");

    const userRes = await fetch(`${app.base}/api/admin/ai-cost?range=7&group=user`, { headers });
    assert.equal(userRes.status, 200);
    const userBody = (await userRes.json()) as {
      totalYuan: number;
      costYuan: number;
      items: { userId: number; costNanos: number; costYuan: number }[];
    };
    assert.equal(userBody.items.length, 2);
    assert.equal(userBody.totalYuan, 0.3);
    assert.equal(userBody.costYuan, 0.3);
    assert.equal(String(userBody.totalYuan), "0.3");
  } finally {
    await app.close();
  }
});
