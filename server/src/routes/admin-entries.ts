/** 管理后台查看当前 Markdown 日记、统计和鉴权附件。 */
import { Router } from "express";
import { addDaysYmd, shanghaiYmd } from "../admin-time";
import { getDb } from "../db";
import { journalPhoto } from "../journal-media";
import { validateJournalSnapshot } from "../markdown-diary";
import { maskOpenid } from "../mask";
import { countOf, pageParams } from "./admin-query";

export const adminEntriesRouter = Router();
const currentDocument = "FROM journal_documents d JOIN users u ON u.id=d.user_id";

type JournalRow = {
  id: number; user_id: number; thread_id: string; revision: number; created_at: string;
  updated_at: string; nickname: string; openid: string; snapshot_json: string;
};

/** 普通列表和详情使用同一套账户脱敏与 Markdown 标题。 */
function displayEntry(row: JournalRow) {
  const snapshot = validateJournalSnapshot(JSON.parse(row.snapshot_json));
  const title = /^#[ \t]+([^\r\n]+)/.exec(snapshot.markdown)?.[1] || snapshot.title || "";
  return {
    id: row.id, userId: row.user_id, date: row.thread_id, revision: row.revision, nick: row.nickname || "铁子",
    openidMasked: maskOpenid(row.openid), title, bodyPreview: snapshot.markdown.slice(0, 80),
    wordCount: Array.from(snapshot.markdown).length, photoCount: snapshot.photoRefs.length,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

/** 卡片汇总所有日记，列表可按上海日期和昵称筛选。 */
adminEntriesRouter.get("/", (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const today = shanghaiYmd();
  const { totalAll, todayCount, new7, withPhoto } = getDb().prepare(`
    SELECT COUNT(*) AS totalAll, COUNT(CASE WHEN d.thread_id=?1 THEN 1 END) AS todayCount,
      COUNT(CASE WHEN d.thread_id BETWEEN ?2 AND ?1 THEN 1 END) AS new7,
      COUNT(CASE WHEN json_array_length(d.snapshot_json,'$.photoRefs')>0 THEN 1 END) AS withPhoto ${currentDocument}
  `).get(today, addDaysYmd(today, -6)) as Record<string, number>;
  const filters: string[] = [];
  const params: string[] = [];
  if (typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) {
    filters.push("d.thread_id=?");
    params.push(req.query.date);
  }
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query) {
    // 搜索框写的是「昵称或编号」，所以昵称和用户编号都能搜；「#2」按编号 2 处理。
    const like = `%${query.replace(/[%_\\]/g, "\\$&")}%`;
    const idText = query.replace(/^#/, "");
    const idLike = `%${idText.replace(/[%_\\]/g, "\\$&")}%`;
    filters.push("(COALESCE(NULLIF(u.nickname, ''), '铁子') LIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT) LIKE ? ESCAPE '\\')");
    params.push(like, idLike);
  }
  const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
  const rows = getDb().prepare(`
    SELECT d.*,u.nickname,u.openid
    ${currentDocument} ${where} ORDER BY d.thread_id DESC,d.id DESC LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as JournalRow[];
  res.json({
    cards: { total: totalAll, today: todayCount, new7, photoRate: totalAll ? withPhoto / totalAll : 0 },
    total: countOf(`SELECT COUNT(*) AS n ${currentDocument} ${where}`, ...params),
    items: rows.map(displayEntry),
  });
});

/** 只取日记当前快照，供后台详情与附件授权共用。 */
function findEntry(id: string): JournalRow | undefined {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return undefined;
  return getDb().prepare(`SELECT d.*,u.nickname,u.openid ${currentDocument} WHERE d.id=?`)
    .get(Number(id)) as JournalRow | undefined;
}

/** 读取用户实际保存的正文和有序照片。 */
adminEntriesRouter.get("/:id", (req, res) => {
  const row = findEntry(req.params.id);
  if (!row) { res.status(404).json({ error: "not_found" }); return; }
  const snapshot = validateJournalSnapshot(JSON.parse(row.snapshot_json));
  res.json({ ...displayEntry(row), markdown: snapshot.markdown, photoRefs: snapshot.photoRefs });
});

/** 照片端点仍需后台口令，而且照片必须在该篇日记当前快照中。 */
adminEntriesRouter.get("/:id/media/:ref", (req, res) => {
  const row = findEntry(req.params.id);
  if (!row || !validateJournalSnapshot(JSON.parse(row.snapshot_json)).photoRefs.includes(req.params.ref)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.type("jpeg").set("Cache-Control", "private, no-store").send(Buffer.from(journalPhoto(row.user_id, req.params.ref)));
});
