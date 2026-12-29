/** 解析管理列表分页参数并提供计数查询。 */
import { getDb } from "../db";

/** SQLite 的 LIMIT 和 OFFSET 必须为整数。 */
export function pageParams(query: { limit?: unknown; offset?: unknown }): { limit: number; offset: number } {
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(query.limit)) || 50));
  const requestedOffset = Number(query.offset);
  const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
  return { limit, offset };
}

/** 绑定可用于计数查询的 SQLite 参数。 */
export function countOf(sql: string, ...params: (string | number)[]): number {
  const row = getDb().prepare(sql).get(...params) as { n?: number } | undefined;
  return Number(row?.n) || 0;
}

/** 正整数 id；非法返回 null。 */
export function positiveId(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

/** 查询串模糊匹配，转义 LIKE 通配符。 */
export function likeContains(raw: string): string {
  return `%${raw.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
}
