/**
 * 管理后台 API。除 /login 外均需 ADMIN_TOKEN。
 */
import { Router } from "express";
import { adminRequired, adminTokenConfigured, adminTokenMatches } from "../admin-auth";
import {
  addDaysYmd,
  shanghaiStartIso,
  shanghaiYmd,
  ymdRangeInclusive,
} from "../admin-time";
import { summarizeAiCalls } from "../ai-metrics";
import { getDb } from "../db";
import { maskOpenid } from "../mask";
import { normalizePenStyle, PEN_STYLE_LABELS } from "../pen-style";
import { loadVisitSeries, loadWxAdminSnapshot } from "../wx-analytics";
import { planFieldsFromRow, effectivePlanTierCounts } from "../plan-service";
import { adminEntriesRouter } from "./admin-entries";
import { countOf, pageParams } from "./admin-query";
import { attachAdminPlanRoutes } from "./admin-plan";

export const adminRouter = Router();

const FEEDBACK_TYPE_LABEL: Record<string, string> = {
  bug: "缺陷",
  feature: "建议",
  other: "其他",
};

/** 直接按每篇日记的上海业务日期分组，补齐没有日记的日期。 */
function entriesTrendInRange(startYmd: string, endYmd: string, days: string[]): { date: string; count: number }[] {
  const rows = getDb()
    .prepare("SELECT thread_id,COUNT(*) AS n FROM journal_documents WHERE thread_id BETWEEN ? AND ? GROUP BY thread_id")
    .all(startYmd, endYmd) as { thread_id: string; n: number }[];
  const map = new Map(rows.map((row) => [row.thread_id, row.n]));
  return days.map((date) => ({ date, count: map.get(date) || 0 }));
}

adminRouter.post("/login", (req, res) => {
  if (!adminTokenConfigured()) {
    res.status(503).json({ error: "misconfigured", message: "ADMIN_TOKEN missing" });
    return;
  }
  const token = String(req.body?.token || "").trim();
  if (!adminTokenMatches(token)) {
    res.status(401).json({ error: "unauthorized", message: "invalid admin token" });
    return;
  }
  res.json({ ok: true });
});

adminRouter.use(adminRequired);
adminRouter.use("/entries", adminEntriesRouter);

adminRouter.get("/overview", async (req, res) => {
  const range = String(req.query.range || "7") === "30" ? 30 : 7;
  const today = shanghaiYmd();
  const start = addDaysYmd(today, -(range - 1));
  const days = ymdRangeInclusive(today, range);

  const userCount = countOf("SELECT COUNT(*) AS n FROM users");
  const entryCount = countOf("SELECT COUNT(*) AS n FROM journal_documents");
  const todayEntries = countOf("SELECT COUNT(*) AS n FROM journal_documents WHERE thread_id=?", today);
  const pendingFeedback = countOf("SELECT COUNT(*) AS n FROM feedback WHERE status = 'pending'");

  const wx = await loadVisitSeries(range);
  const entriesSeries = entriesTrendInRange(start, today, days);

  res.json({
    cards: {
      dau: wx.latestDau,
      userCount,
      entryCount,
      todayEntries,
      pendingFeedback,
    },
    range,
    trend: {
      dau: wx.series,
      entries: entriesSeries,
      dauDegraded: wx.degraded,
    },
  });
});

adminRouter.get("/feedback", (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const status = String(req.query.status || "all");
  const where = status === "pending" || status === "done" ? "WHERE f.status = ?" : "";
  const params = status === "pending" || status === "done" ? [status] : [];
  const total = countOf(`SELECT COUNT(*) AS n FROM feedback f ${where}`, ...params);
  const rows = getDb()
    .prepare(
      `SELECT f.id, f.type, f.content, f.contact, f.status, f.note, f.created_at,
              u.openid, u.nickname
       FROM feedback f
       LEFT JOIN users u ON u.id = f.user_id
       ${where}
       ORDER BY f.created_at DESC, f.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as {
    id: number;
    type: string;
    content: string;
    contact: string;
    status: string;
    note: string;
    created_at: string;
    openid: string;
    nickname: string;
  }[];

  res.json({
    total,
    items: rows.map((r) => ({
      id: r.id,
      type: r.type,
      typeLabel: FEEDBACK_TYPE_LABEL[r.type] || r.type,
      content: r.content,
      contact: r.contact || "",
      status: r.status || "pending",
      note: r.note || "",
      createdAt: r.created_at,
      nick: r.nickname || "铁子",
      openidMasked: maskOpenid(r.openid || ""),
    })),
  });
});

adminRouter.patch("/feedback/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  const exist = getDb().prepare("SELECT id, status, note FROM feedback WHERE id = ?").get(id) as
    | { id: number; status: string; note: string }
    | undefined;
  if (!exist) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const nextStatus = req.body?.status != null ? String(req.body.status) : exist.status;
  if (nextStatus !== "pending" && nextStatus !== "done") {
    res.status(400).json({ error: "bad_request", message: "status must be pending or done" });
    return;
  }
  const note = req.body?.note != null ? String(req.body.note).slice(0, 200) : exist.note;
  getDb().prepare("UPDATE feedback SET status = ?, note = ? WHERE id = ?").run(nextStatus, note, id);
  const row = getDb().prepare("SELECT id, status, note FROM feedback WHERE id = ?").get(id);
  res.json({ ok: true, item: row });
});

adminRouter.get("/users", (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const today = shanghaiYmd();
  const d7 = addDaysYmd(today, -6);
  const d30 = addDaysYmd(today, -29);
  const total = countOf("SELECT COUNT(*) AS n FROM users");
  const new7 = countOf("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", shanghaiStartIso(d7));
  const active30 = countOf(
    "SELECT COUNT(DISTINCT user_id) AS n FROM journal_documents WHERE thread_id BETWEEN ? AND ?",
    d30, today
  );
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.openid, u.nickname, u.created_at, u.last_login_at, u.pen_style, u.onboarded, p.plan, p.expires_at,
              (SELECT COUNT(*) FROM journal_documents e WHERE e.user_id=u.id) AS entry_count,
              (SELECT MAX(e.thread_id) FROM journal_documents e WHERE e.user_id=u.id) AS last_entry_at
       FROM users u LEFT JOIN user_plans p ON p.user_id = u.id
       ORDER BY u.last_login_at DESC, u.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(limit, offset) as {
    id: number;
    openid: string;
    nickname: string;
    created_at: string;
    last_login_at: string;
    pen_style: string;
    onboarded: number;
    plan: string | null;
    expires_at: string | null;
    entry_count: number;
    last_entry_at: string | null;
  }[];

  const now = new Date();
  const tiers = effectivePlanTierCounts(now);
  res.json({
    cards: { total, new7, active30, ...tiers },
    total,
    items: rows.map((r) => {
      return {
        id: r.id,
        nick: r.nickname || "铁子",
        openidMasked: maskOpenid(r.openid),
        entryCount: Number(r.entry_count) || 0,
        lastEntryDate: r.last_entry_at || "",
        penStyle: PEN_STYLE_LABELS[normalizePenStyle(r.pen_style)],
        onboarded: Number(r.onboarded) ? 1 : 0,
        lastLoginAt: r.last_login_at,
        createdAt: r.created_at,
        ...planFieldsFromRow(r, now),
      };
    }),
  });
});

attachAdminPlanRoutes(adminRouter);

adminRouter.get("/ai", (req, res) => {
  const range = String(req.query.range || "7");
  res.json(summarizeAiCalls(range));
});

adminRouter.get("/wx", async (req, res) => {
  const range = String(req.query.range || "7") === "30" ? "30" : "7";
  try {
    const snap = await loadWxAdminSnapshot(range);
    res.json(snap);
  } catch {
    const today = shanghaiYmd();
    const yesterday = addDaysYmd(today, -1);
    res.json({
      range: range === "30" ? 30 : 7,
      yesterday: { date: yesterday, visitUv: null, visitUvNew: null, visitPv: null, sessionCnt: null, stayTimeUv: null, stayTimeSession: null, visitDepth: null },
      trend: [],
      portrait: null,
      retain: null,
      degraded: true,
    });
  }
});
