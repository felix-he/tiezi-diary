/** 规格 EMPTY / LOADING / ERROR 查询态（开发者工具 smoke / 验收） */
export type ScreenQueryState = "empty" | "loading" | "error";

export function normalizeScreenQueryState(
  value: unknown,
): ScreenQueryState | null {
  return value === "empty" || value === "loading" || value === "error"
    ? value
    : null;
}

/** 有 state 查询时优先于 baseline，不走真实接口/本地记录拼装该态。 */
export function screenQueryOverridesBaseline(
  state: ScreenQueryState | null,
): boolean {
  return state !== null;
}

type PageRouteInstance = {
  readonly options?: Record<string, unknown>;
  readonly $page?: { readonly fullPath?: string };
  readonly route?: string;
};

function omitUndefined(
  source: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

/** 从 uni-app 页 `fullPath`（含 query）解析参数。 */
export function parseQueryFromFullPath(fullPath: string): Record<string, unknown> {
  const normalized = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const queryStart = normalized.indexOf("?");
  if (queryStart < 0) return {};
  const search = normalized.slice(queryStart + 1);
  const out: Record<string, unknown> = {};
  for (const part of search.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : "";
    const key = decodeURIComponent(rawKey);
    out[key] = decodeURIComponent(rawVal);
  }
  return out;
}

function readCurrentPageInstance(
  getPages: () => unknown[],
): PageRouteInstance | undefined {
  const pages = getPages();
  return pages[pages.length - 1] as PageRouteInstance | undefined;
}

/** onLoad：仅以本次路由参数为准。 */
export function resolveRouteQueryFromLoad(
  loadOptions?: Record<string, unknown>,
): Record<string, unknown> {
  if (!loadOptions) return {};
  return omitUndefined(loadOptions);
}

/**
 * onShow / tab 再进：优先读当前页 `$page.fullPath` 的 query，
 * 避免 `getCurrentPages().options` 仍停留在上一次导航。
 */
export function resolveRouteQueryFromShow(
  getPages: () => unknown[] = getCurrentPages,
): Record<string, unknown> {
  const current = readCurrentPageInstance(getPages);
  const fullPath = current?.$page?.fullPath;
  if (typeof fullPath === "string") {
    return fullPath.includes("?") ? parseQueryFromFullPath(fullPath) : {};
  }
  if (current?.options) {
    return omitUndefined(current.options);
  }
  return {};
}

/** 路由 query 无 `state` 键时返回 null，清除查询冻结态。 */
export function screenStateFromRouteQuery(
  query: Record<string, unknown>,
): ScreenQueryState | null {
  if (!Object.prototype.hasOwnProperty.call(query, "state")) {
    return null;
  }
  return normalizeScreenQueryState(query.state);
}
