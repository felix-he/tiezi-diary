/** AI 代理调用计数：聊着写正文 / 聊着写对话。 */
import { addDaysYmd, shanghaiStartIso, shanghaiYmd } from "./admin-time";
import { getDb, nowIso } from "./db";

export type AiKind = "page_text" | "talk";
export type AiOutcome = "ok" | "fail" | "timeout";

type KindAgg = { kind: string; total: number; fail: number; timeout: number };

function normalizeOutcome(outcome: AiOutcome | boolean): { ok: number; outcomeDb: string } {
  if (typeof outcome === "boolean") {
    return outcome ? { ok: 1, outcomeDb: "ok" } : { ok: 0, outcomeDb: "fail" };
  }
  if (outcome === "ok") return { ok: 1, outcomeDb: "ok" };
  return { ok: 0, outcomeDb: outcome };
}

export function recordAiCall(kind: AiKind, outcome: AiOutcome | boolean): void {
  const { ok, outcomeDb } = normalizeOutcome(outcome);
  getDb()
    .prepare("INSERT INTO ai_calls (kind, ok, outcome, created_at) VALUES (?, ?, ?, ?)")
    .run(kind, ok, outcomeDb, nowIso());
}

function parseRange(rangeRaw: string): "7" | "30" | "all" {
  if (rangeRaw === "30") return "30";
  if (rangeRaw === "all") return "all";
  return "7";
}

function windowStartIso(range: "7" | "30" | "all"): string | null {
  if (range === "all") return null;
  const today = shanghaiYmd();
  const days = range === "30" ? 30 : 7;
  return shanghaiStartIso(addDaysYmd(today, -(days - 1)));
}

export function summarizeAiCalls(rangeRaw = "7") {
  const range = parseRange(rangeRaw);
  const startIso = windowStartIso(range);
  const rows = getDb().prepare(
    `SELECT kind, COUNT(*) AS total, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) AS fail,
            SUM(CASE WHEN outcome='timeout' THEN 1 ELSE 0 END) AS timeout
     FROM ai_calls WHERE kind IN ('page_text', 'talk') ${startIso ? "AND created_at >= ?" : ""}
     GROUP BY kind`
  ).all(...(startIso ? [startIso] : [])) as KindAgg[];
  function stats(kind: AiKind) {
    const row = rows.find((item) => item.kind === kind);
    const total = row?.total ?? 0;
    const fail = row?.fail ?? 0;
    return { total, fail, failRate: total ? fail / total : 0, timeout: row?.timeout ?? 0 };
  }
  return { range, pageText: stats("page_text"), talk: stats("talk") };
}
