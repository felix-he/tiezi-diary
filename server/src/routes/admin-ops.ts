/** 管理端概览、用户检索与 AI 费用账本。 */
import type { IRouter, Response } from "express";
import {
  addDaysYmd,
  shanghaiStartIso,
  shanghaiYmd,
  ymdRangeInclusive,
} from "../admin-time";
import { summarizeAdminUserEntitlement, listHighCostTrainUsers } from "../billing/entitlements";
import { nanosToYuan } from "../billing/pricing";
import {
  countActiveTrialPacks,
  listExhaustedUnrevokedPacks,
  listExpiringActivePacks,
  listHighCostTrialPacks,
  summarizeUserTrialPacks,
} from "../billing/trial-packs";
import {
  summarizeSettledAiCostByDay,
  summarizeSettledAiCostByUser,
  sumSettledCostNanosInDays,
} from "../billing/ledger";
import { getDb } from "../db";
import { maskOpenid } from "../mask";
import { normalizePenStyle, PEN_STYLE_LABELS } from "../pen-style";
import { planFieldsFromRow, effectivePlanTierCounts } from "../plan-service";
import { loadVisitSeries } from "../wx-analytics";
import { countOf, likeContains, pageParams } from "./admin-query";

const ENTITLEMENT_FILTERS = new Set(["own", "train", "trial", "none", "all"]);

type UserListRow = {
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
};

/** 直接按每篇日记的上海业务日期分组，补齐没有日记的日期。 */
function entriesTrendInRange(
  startYmd: string,
  endYmd: string,
  days: string[]
): { date: string; count: number }[] {
  const rows = getDb()
    .prepare(
      "SELECT thread_id,COUNT(*) AS n FROM journal_documents WHERE thread_id BETWEEN ? AND ? GROUP BY thread_id"
    )
    .all(startYmd, endYmd) as { thread_id: string; n: number }[];
  const map = new Map(rows.map((row) => [row.thread_id, row.n]));
  return days.map((date) => ({ date, count: map.get(date) || 0 }));
}

/** 概览卡片、趋势与运营告警。 */
export async function overviewHandler(
  req: { query: { range?: unknown } },
  res: Response
): Promise<void> {
  const range = String(req.query.range || "7") === "30" ? 30 : 7;
  const today = shanghaiYmd();
  const start = addDaysYmd(today, -(range - 1));
  const days = ymdRangeInclusive(today, range);
  const d30 = addDaysYmd(today, -29);
  const d7 = addDaysYmd(today, -6);

  const userCount = countOf("SELECT COUNT(*) AS n FROM users");
  const entryCount = countOf("SELECT COUNT(*) AS n FROM journal_documents");
  const todayEntries = countOf("SELECT COUNT(*) AS n FROM journal_documents WHERE thread_id=?", today);
  const pendingFeedback = countOf("SELECT COUNT(*) AS n FROM feedback WHERE status = 'pending'");
  const pendingOrProcessingFeedback = countOf(
    "SELECT COUNT(*) AS n FROM feedback WHERE status IN ('pending', 'processing')"
  );
  const activeUsers = countOf(
    "SELECT COUNT(DISTINCT user_id) AS n FROM journal_documents WHERE thread_id BETWEEN ? AND ?",
    d30,
    today
  );
  const now = new Date();
  const tiers = effectivePlanTierCounts(now);

  const wx = await loadVisitSeries(range);
  const entriesSeries = entriesTrendInRange(start, today, days);

  res.json({
    cards: {
      dau: wx.latestDau,
      userCount,
      entryCount,
      todayEntries,
      pendingFeedback,
      pendingOrProcessingFeedback,
      activeUsers,
      activeTrialPacks: countActiveTrialPacks(now),
      paidEntitlements: tiers.train,
      aiCost7dYuan: nanosToYuan(sumSettledCostNanosInDays(d7, today)),
      aiCost30dYuan: nanosToYuan(sumSettledCostNanosInDays(d30, today)),
    },
    range,
    trend: {
      dau: wx.series,
      entries: entriesSeries,
      dauDegraded: wx.degraded,
    },
    alerts: {
      expiringPacks: listExpiringActivePacks(3 * 86_400_000, now),
      exhaustedPacks: listExhaustedUnrevokedPacks(now),
      highCost: [
        ...listHighCostTrialPacks(0.8, now).map((item) => ({
          kind: "pack" as const,
          ...item,
          costYuan: item.costUsedYuan,
          aiCostYuan: item.costUsedYuan,
        })),
        ...listHighCostTrainUsers(0.8, now).map((item) => ({
          kind: "train" as const,
          ...item,
          costYuan: item.costUsedYuan,
          aiCostYuan: item.costUsedYuan,
        })),
      ],
    },
  });
}

const USER_SELECT = `SELECT u.id, u.openid, u.nickname, u.created_at, u.last_login_at, u.pen_style, u.onboarded, p.plan, p.expires_at,
              (SELECT COUNT(*) FROM journal_documents e WHERE e.user_id=u.id) AS entry_count,
              (SELECT MAX(e.thread_id) FROM journal_documents e WHERE e.user_id=u.id) AS last_entry_at
       FROM users u LEFT JOIN user_plans p ON p.user_id = u.id`;

/** 用户列表行补齐档位、体验包汇总与权益字段。 */
function presentUser(row: UserListRow, now: Date) {
  return {
    id: row.id,
    nick: row.nickname || "铁子",
    openidMasked: maskOpenid(row.openid),
    entryCount: Number(row.entry_count) || 0,
    lastEntryDate: row.last_entry_at || "",
    penStyle: PEN_STYLE_LABELS[normalizePenStyle(row.pen_style)],
    onboarded: Number(row.onboarded) ? 1 : 0,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    ...planFieldsFromRow(row, now),
    trialPacks: summarizeUserTrialPacks(row.id, now),
    ...summarizeAdminUserEntitlement(row.id, now),
  };
}

/** 昵称、用户 id 与 openid 的模糊匹配条件。 */
function userSearchClause(q: string): { where: string; params: string[] } {
  if (!q) return { where: "", params: [] };
  const like = likeContains(q);
  return {
    where:
      "WHERE (COALESCE(NULLIF(u.nickname, ''), '铁子') LIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT) LIKE ? ESCAPE '\\' OR u.openid LIKE ? ESCAPE '\\')",
    params: [like, like, like],
  };
}

/** 用户列表，支持昵称/id/openid 与权益筛选。 */
export function listUsersHandler(
  req: { query: { limit?: unknown; offset?: unknown; q?: unknown; entitlement?: unknown } },
  res: Response
): void {
  const { limit, offset } = pageParams(req.query);
  const q = String(req.query.q || "").trim();
  const entitlementRaw = String(req.query.entitlement || "all");
  if (!ENTITLEMENT_FILTERS.has(entitlementRaw)) {
    res.status(400).json({ error: "bad_request", message: "entitlement 无效" });
    return;
  }
  const today = shanghaiYmd();
  const d7 = addDaysYmd(today, -6);
  const d30 = addDaysYmd(today, -29);
  const cardsTotal = countOf("SELECT COUNT(*) AS n FROM users");
  const new7 = countOf("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", shanghaiStartIso(d7));
  const active30 = countOf(
    "SELECT COUNT(DISTINCT user_id) AS n FROM journal_documents WHERE thread_id BETWEEN ? AND ?",
    d30,
    today
  );
  const now = new Date();
  const tiers = effectivePlanTierCounts(now);
  const search = userSearchClause(q);

  let presented: ReturnType<typeof presentUser>[];
  let total: number;
  if (entitlementRaw === "all") {
    total = countOf(`SELECT COUNT(*) AS n FROM users u ${search.where}`, ...search.params);
    const rows = getDb()
      .prepare(
        `${USER_SELECT}
         ${search.where}
         ORDER BY u.last_login_at DESC, u.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...search.params, limit, offset) as UserListRow[];
    presented = rows.map((row) => presentUser(row, now));
  } else {
    const rows = getDb()
      .prepare(
        `${USER_SELECT}
         ${search.where}
         ORDER BY u.last_login_at DESC, u.id DESC`
      )
      .all(...search.params) as UserListRow[];
    const filtered = rows
      .map((row) => presentUser(row, now))
      .filter((item) => item.entitlementKind === entitlementRaw);
    total = filtered.length;
    presented = filtered.slice(offset, offset + limit);
  }

  res.json({
    cards: { total: cardsTotal, new7, active30, ...tiers },
    total,
    items: presented,
  });
}

/** 已结算 AI 费用账本，按日或按用户。 */
export function aiCostHandler(
  req: { query: { range?: unknown; group?: unknown } },
  res: Response
): void {
  const rangeRaw = String(req.query.range || "7");
  if (rangeRaw !== "7" && rangeRaw !== "30" && rangeRaw !== "all") {
    res.status(400).json({ error: "bad_request", message: "range 须为 7、30 或 all" });
    return;
  }
  const group = String(req.query.group || "day");
  if (group !== "day" && group !== "user") {
    res.status(400).json({ error: "bad_request", message: "group 须为 day 或 user" });
    return;
  }
  const today = shanghaiYmd();
  const startYmd = rangeRaw === "all" ? null : addDaysYmd(today, rangeRaw === "30" ? -29 : -6);
  const withAliases = <T extends { turns: number; imageCount: number; costYuan: number }>(row: T) => ({
    ...row,
    talks: row.turns,
    photos: row.imageCount,
  });
  if (group === "day") {
    const items = summarizeSettledAiCostByDay(startYmd, today, nanosToYuan).map(withAliases);
    const totalNanos = items.reduce((sum, row) => sum + row.costNanos, 0);
    const totalYuan = nanosToYuan(totalNanos);
    res.json({ range: rangeRaw, group, items, totalYuan, costYuan: totalYuan });
    return;
  }
  const grouped = summarizeSettledAiCostByUser(startYmd, today, nanosToYuan);
  const items = grouped.map((row) => {
    const user = getDb()
      .prepare("SELECT nickname, openid FROM users WHERE id = ?")
      .get(row.userId) as { nickname: string; openid: string } | undefined;
    return withAliases({
      ...row,
      nick: user?.nickname || "铁子",
      openidMasked: maskOpenid(user?.openid || ""),
    });
  });
  const totalNanos = items.reduce((sum, row) => sum + row.costNanos, 0);
  const totalYuan = nanosToYuan(totalNanos);
  res.json({ range: rangeRaw, group, items, totalYuan, costYuan: totalYuan });
}

/** 挂到已鉴权的 adminRouter 上。 */
export function attachAdminOpsRoutes(router: IRouter): void {
  router.get("/overview", overviewHandler);
  router.get("/users", listUsersHandler);
  router.get("/ai-cost", aiCostHandler);
}
