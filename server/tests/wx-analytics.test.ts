process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { addDaysYmd, shanghaiYmd } from "../src/admin-time";
import { closeDb, ensureDb, getDb } from "../src/db";
import { loadRetain, loadVisitSeries } from "../src/wx-analytics";

test("visit series caches successful days and does not throw on fetch fail", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM wx_visit_daily;");

  let fetches = 0;
  const fetchImpl = async () => {
    fetches += 1;
    return {
      ok: true,
      json: async () => ({
        list: [
          {
            visit_uv: 4,
            visit_pv: 5,
            session_cnt: 2,
            visit_uv_new: 1,
            stay_time_uv: 12,
            visit_depth: 1.5,
          },
        ],
      }),
    } as Response;
  };

  const first = await loadVisitSeries(7, {
    skipRemote: false,
    fetchImpl,
    getToken: async () => "tok",
  });
  assert.equal(first.series.length, 7);
  const today = shanghaiYmd();
  const todayPoint = first.series.find((p) => p.date === today);
  assert.equal(todayPoint?.dau, null);
  const yesterday = addDaysYmd(today, -1);
  const yPoint = first.series.find((p) => p.date === yesterday);
  assert.equal(yPoint?.dau, 4);
  assert.equal(fetches, 6);

  const cached = fetches;
  const second = await loadVisitSeries(7, {
    skipRemote: false,
    fetchImpl,
    getToken: async () => "tok",
  });
  assert.equal(fetches, cached);
  assert.equal(second.latestDau?.value, 4);

  getDb().exec("DELETE FROM wx_visit_daily;");
  const failing = await loadVisitSeries(7, {
    skipRemote: false,
    fetchImpl: async () => {
      throw new Error("network");
    },
    getToken: async () => "tok",
  });
  assert.equal(failing.degraded, true);
  assert.ok(failing.series.every((p) => p.dau == null));
  closeDb();
});

test("stale visit cache without visit_uv_new triggers refetch", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM wx_visit_daily;");
  const yesterday = addDaysYmd(shanghaiYmd(), -1);
  getDb()
    .prepare(
      `INSERT INTO wx_visit_daily (ref_date, visit_uv, visit_pv, session_cnt, fetched_at)
       VALUES (?, 9, 1, 1, ?)`
    )
    .run(yesterday, new Date().toISOString());
  let fetches = 0;
  await loadVisitSeries(7, {
    skipRemote: false,
    fetchImpl: async () => {
      fetches += 1;
      return {
        ok: true,
        json: async () => ({
          list: [{ visit_uv: 9, visit_pv: 1, session_cnt: 1, visit_uv_new: 2 }],
        }),
      } as Response;
    },
    getToken: async () => "tok",
  });
  assert.ok(fetches >= 1);
  const row = getDb()
    .prepare("SELECT visit_uv_new FROM wx_visit_daily WHERE ref_date = ?")
    .get(yesterday) as { visit_uv_new: number };
  assert.equal(row.visit_uv_new, 2);
  closeDb();
});

test("retain does not cache failures and retries on next call", async () => {
  process.env.MOCK_WX = "1";
  await ensureDb();
  getDb().exec("DELETE FROM wx_cube_cache;");
  const ref = addDaysYmd(shanghaiYmd(), -2);
  let calls = 0;
  const fetchImpl = async (input: RequestInfo | URL) => {
    const url = String(input);
    assert.ok(url.includes("getweanalysisappiddailyretaininfo"));
    calls += 1;
    if (calls === 1) {
      throw new Error("network");
    }
    return {
      ok: true,
      json: async () => ({
        visit_uv_new: [
          { key: 0, value: 10 },
          { key: 1, value: 3 },
        ],
      }),
    } as Response;
  };
  const deps = { skipRemote: false, getToken: async () => "tok", fetchImpl };

  const first = await loadRetain(ref, deps, false);
  assert.equal(first, null);
  const poisoned = getDb().prepare("SELECT payload FROM wx_cube_cache WHERE cache_key = ?").get(`retain:${ref}`);
  assert.equal(poisoned, undefined);

  const second = await loadRetain(ref, deps, false);
  assert.equal(second?.count, 3);
  assert.equal(calls, 2);
  closeDb();
});
