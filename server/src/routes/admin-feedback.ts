/** 管理端反馈列表、详情与三态处理。 */
import type { IRouter, Response } from "express";
import { getDb } from "../db";
import { maskOpenid } from "../mask";
import { countOf, pageParams, positiveId } from "./admin-query";

const FEEDBACK_TYPE_LABEL: Record<string, string> = {
  bug: "缺陷",
  feature: "建议",
  other: "其他",
};

const FEEDBACK_FILTERS = new Set(["all", "pending", "processing", "done", "resolved"]);
const FEEDBACK_PATCH_STATUSES = new Set(["pending", "processing", "done", "resolved"]);

type FeedbackJoinRow = {
  id: number;
  type: string;
  content: string;
  contact: string;
  status: string;
  note: string;
  created_at: string;
  user_id: number | null;
  openid: string;
  nickname: string;
};

/** 未知或空状态按待处理展示；已解决统一返回 done。 */
function displayFeedbackStatus(stored: string): string {
  if (stored === "processing") return "processing";
  if (stored === "done" || stored === "resolved") return "done";
  return "pending";
}

/** 客户端 resolved/done 一律落库为 done。 */
function persistFeedbackStatus(raw: string): string | null {
  if (raw === "pending" || raw === "processing") return raw;
  if (raw === "done" || raw === "resolved") return "done";
  return null;
}

/** 列表与详情共用的反馈条目。 */
function feedbackItem(row: FeedbackJoinRow) {
  return {
    id: row.id,
    type: row.type,
    typeLabel: FEEDBACK_TYPE_LABEL[row.type] || row.type,
    content: row.content,
    contact: row.contact || "",
    status: displayFeedbackStatus(row.status || "pending"),
    note: row.note || "",
    createdAt: row.created_at,
    nick: row.nickname || "铁子",
    userId: row.user_id ?? null,
    openidMasked: maskOpenid(row.openid || ""),
  };
}

/** 反馈列表；done/resolved 同时匹配已解决记录。 */
function listFeedbackHandler(
  req: { query: { status?: unknown; limit?: unknown; offset?: unknown } },
  res: Response
): void {
  const { limit, offset } = pageParams(req.query);
  const status = String(req.query.status || "all");
  if (!FEEDBACK_FILTERS.has(status)) {
    res.status(400).json({ error: "bad_request", message: "status 无效" });
    return;
  }
  let where = "";
  const params: string[] = [];
  if (status === "pending" || status === "processing") {
    where = "WHERE f.status = ?";
    params.push(status);
  } else if (status === "done" || status === "resolved") {
    where = "WHERE f.status IN ('done', 'resolved')";
  }
  const total = countOf(`SELECT COUNT(*) AS n FROM feedback f ${where}`, ...params);
  const rows = getDb()
    .prepare(
      `SELECT f.id, f.type, f.content, f.contact, f.status, f.note, f.created_at, f.user_id,
              u.openid, u.nickname
       FROM feedback f
       LEFT JOIN users u ON u.id = f.user_id
       ${where}
       ORDER BY f.created_at DESC, f.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as FeedbackJoinRow[];

  res.json({
    total,
    items: rows.map(feedbackItem),
  });
}

/** 单条反馈详情。 */
function getFeedbackHandler(req: { params: { id?: string } }, res: Response): void {
  const id = positiveId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  const row = getDb()
    .prepare(
      `SELECT f.id, f.type, f.content, f.contact, f.status, f.note, f.created_at, f.user_id,
              u.openid, u.nickname
       FROM feedback f
       LEFT JOIN users u ON u.id = f.user_id
       WHERE f.id = ?`
    )
    .get(id) as FeedbackJoinRow | undefined;
  if (!row) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json(feedbackItem(row));
}

/** 更新反馈状态与备注；已解决落库为 done。 */
function patchFeedbackHandler(
  req: { params: { id?: string }; body?: { status?: unknown; note?: unknown } },
  res: Response
): void {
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
  const nextStatusRaw = req.body?.status != null ? String(req.body.status) : exist.status;
  if (req.body?.status != null && !FEEDBACK_PATCH_STATUSES.has(String(req.body.status))) {
    res.status(400).json({ error: "bad_request", message: "status must be pending or done" });
    return;
  }
  const nextStatus =
    persistFeedbackStatus(nextStatusRaw) ?? persistFeedbackStatus(exist.status) ?? "pending";
  const note = req.body?.note != null ? String(req.body.note).slice(0, 200) : exist.note;
  getDb().prepare("UPDATE feedback SET status = ?, note = ? WHERE id = ?").run(nextStatus, note, id);
  const row = getDb().prepare("SELECT id, status, note FROM feedback WHERE id = ?").get(id);
  res.json({ ok: true, item: row });
}

/** 挂到已鉴权的 adminRouter 上。 */
export function attachAdminFeedbackRoutes(router: IRouter): void {
  router.get("/feedback", listFeedbackHandler);
  router.get("/feedback/:id", getFeedbackHandler);
  router.patch("/feedback/:id", patchFeedbackHandler);
}
