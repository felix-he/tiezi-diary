process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { addDaysYmd, shanghaiYmd } from "../src/admin-time";
import { createApp } from "../src/index";
import { closeDb, ensureDb, getDb, nowIso } from "../src/db";
import { loadWxAdminSnapshot } from "../src/wx-analytics";
import request from "./request";

const TOKEN = "test-admin-token";

test("wx admin portrait omits city and retains mock response", async () => {
  process.env.MOCK_WX = "1";
  process.env.ADMIN_TOKEN = TOKEN;
  await ensureDb();
  getDb().exec("DELETE FROM wx_cube_cache;");
  getDb().exec("DELETE FROM wx_visit_daily;");
  const today = shanghaiYmd();
  const yesterday = addDaysYmd(today, -1);
  const dayBefore = addDaysYmd(today, -2);
  getDb()
    .prepare(
      `INSERT INTO wx_visit_daily (ref_date, visit_uv, visit_pv, session_cnt, visit_uv_new, stay_time_uv, visit_depth, fetched_at)
       VALUES (?, 10, 20, 5, 3, 8.5, 1.2, ?)`
    )
    .run(yesterday, nowIso());

  const snap = await loadWxAdminSnapshot("7", {
    skipRemote: false,
    getToken: async () => "tok",
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes("userportrait")) {
        return {
          ok: true,
          json: async () => ({
            visit_uv: {
              genders: [{ name: "男", value: 6 }],
              ages: [{ name: "18-24", value: 2 }],
              province: [
                { name: "广东", value: 5 },
                { name: "北京", value: 1 },
              ],
              platforms: [{ name: "Android", value: 7 }],
              city: [{ name: "深圳", value: 4 }],
            },
          }),
        } as Response;
      }
      if (url.includes("getweanalysisappiddailyretaininfo")) {
        return {
          ok: true,
          json: async () => ({
            visit_uv_new: [
              { key: 0, value: 4 },
              { key: 1, value: 2 },
            ],
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({ list: [] }) } as Response;
    },
  });
  assert.ok(snap.portrait);
  assert.equal(JSON.stringify(snap.portrait).includes("深圳"), false);
  assert.equal(JSON.stringify(snap.portrait).includes("city"), false);
  assert.equal(snap.retain?.refDate, dayBefore);
  assert.equal(snap.retain?.count, 2);

  const app = await createApp();
  const res = await request(app).get("/api/admin/wx?range=7").auth(TOKEN);
  assert.equal(res.status, 200);
  assert.equal(res.body.yesterday.visitUv, 10);
  closeDb();
});