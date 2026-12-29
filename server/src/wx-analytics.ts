/**
 * 微信数据分析：日趋势、用户画像、日留存。命中缓存不重复请求；失败空点不拖垮后台。
 */
import { config } from "./config";
import { getDb, nowIso } from "./db";
import { logEvent, sanitizeError } from "./logger";
import { getAccessToken } from "./wx";
import { addDaysYmd, shanghaiYmd, ymdRangeInclusive } from "./admin-time";

export type VisitPoint = { date: string; dau: number | null };

export type VisitSeries = {
  series: VisitPoint[];
  latestDau: { date: string; value: number } | null;
  degraded: boolean;
};

export type VisitDayRow = {
  date: string;
  visitUv: number | null;
  visitUvNew: number | null;
  visitPv: number | null;
  sessionCnt: number | null;
  stayTimeUv: number | null;
  stayTimeSession: number | null;
  visitDepth: number | null;
};

export type WxPortrait = {
  genders: { name: string; value: number }[];
  ages: { name: string; value: number }[];
  provinces: { name: string; value: number }[];
  platforms: { name: string; value: number }[];
};

export type WxRetain = {
  refDate: string;
  count: number;
  rate: number;
};

export type WxAdminSnapshot = {
  range: 7 | 30;
  yesterday: Omit<VisitDayRow, "date"> & { date: string };
  trend: VisitDayRow[];
  portrait: WxPortrait | null;
  retain: WxRetain | null;
  degraded: boolean;
  configured: boolean;
  emptyReason: string | null;
};

/** 已配置微信凭据，或当前为 mock 登录。 */
export function wxAnalyticsConfigured(): boolean {
  if (config.mockWx) return true;
  return Boolean(config.wxAppId && config.wxSecret);
}

/** 未配置时给后台的中文空态原因。 */
export function wxAnalyticsEmptyReason(): string | null {
  if (wxAnalyticsConfigured()) return null;
  return "未配置微信小程序凭据，无法拉取官方统计。";
}

export type AnalyticsDeps = {
  fetchImpl?: typeof fetch;
  getToken?: () => Promise<string>;
  /** 为 true 时只读缓存、不打微信（MOCK / 缺凭据 / 测试） */
  skipRemote?: boolean;
};

type CachedVisit = {
  ref_date: string;
  visit_uv: number | null;
  visit_pv: number | null;
  session_cnt: number | null;
  visit_uv_new: number | null;
  stay_time_uv: number | null;
  stay_time_session: number | null;
  visit_depth: number | null;
};

type DailyTrendRemote = {
  visitUv: number;
  visitPv: number;
  sessionCnt: number;
  visitUvNew: number | null;
  stayTimeUv: number | null;
  stayTimeSession: number | null;
  visitDepth: number | null;
};

function shouldSkipRemote(deps?: AnalyticsDeps): boolean {
  if (deps?.skipRemote != null) return deps.skipRemote;
  if (config.mockWx) return true;
  if (!config.wxAppId || !config.wxSecret) return true;
  return false;
}

function cacheNeedsRefresh(cached: CachedVisit | undefined): boolean {
  if (!cached || cached.visit_uv == null) return true;
  return cached.visit_uv_new == null;
}

async function postWxJson<T>(
  url: string,
  body: Record<string, string>,
  deps: AnalyticsDeps | undefined,
  cube: "dailyvisittrend" | "userportrait" | "dailyretain",
): Promise<T | null> {
  const fetchImpl = deps?.fetchImpl || fetch;
  const getToken = deps?.getToken || getAccessToken;
  let token: string;
  try {
    token = await getToken();
  } catch (error) {
    logEvent("error", "wx_api_fail", { api: "analytics_token", cube, error: sanitizeError(error) });
    return null;
  }
  const full =
    `${url}?access_token=${encodeURIComponent(token)}`;
  try {
    const resp = await fetchImpl(full, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await resp.json()) as T & { errcode?: number };
    if (!resp.ok || (data.errcode && data.errcode !== 0)) {
      logEvent("error", "wx_api_fail", {
        api: "analytics",
        cube,
        status: resp.status,
        ...(data.errcode ? { errCode: data.errcode } : {}),
      });
      return null;
    }
    return data;
  } catch (error) {
    logEvent("error", "wx_api_fail", { api: "analytics", cube, error: sanitizeError(error) });
    return null;
  }
}

async function fetchOneDay(
  ymd: string,
  deps?: AnalyticsDeps
): Promise<DailyTrendRemote | null> {
  const compact = ymd.replace(/-/g, "");
  const data = await postWxJson<{
    list?: {
      visit_uv?: number;
      visit_pv?: number;
      session_cnt?: number;
      visit_uv_new?: number;
      stay_time_uv?: number;
      stay_time_session?: number;
      visit_depth?: number;
    }[];
  }>(
    "https://api.weixin.qq.com/datacube/getweanalysisappiddailyvisittrend",
    { begin_date: compact, end_date: compact },
    deps,
    "dailyvisittrend",
  );
  if (!data?.list?.length) return null;
  const row = data.list[0];
  const visitUv = Number(row.visit_uv);
  if (!Number.isFinite(visitUv)) return null;
  const numOrNull = (v: unknown): number | null => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    visitUv,
    visitPv: Number(row.visit_pv) || 0,
    sessionCnt: Number(row.session_cnt) || 0,
    visitUvNew: numOrNull(row.visit_uv_new),
    stayTimeUv: numOrNull(row.stay_time_uv),
    stayTimeSession: numOrNull(row.stay_time_session),
    visitDepth: numOrNull(row.visit_depth),
  };
}

function readCache(ymd: string): CachedVisit | undefined {
  return getDb()
    .prepare(
      `SELECT ref_date, visit_uv, visit_pv, session_cnt, visit_uv_new,
              stay_time_uv, stay_time_session, visit_depth
       FROM wx_visit_daily WHERE ref_date = ?`
    )
    .get(ymd) as CachedVisit | undefined;
}

function writeCache(ymd: string, remote: DailyTrendRemote): void {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO wx_visit_daily
       (ref_date, visit_uv, visit_pv, session_cnt, visit_uv_new,
        stay_time_uv, stay_time_session, visit_depth, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      ymd,
      remote.visitUv,
      remote.visitPv,
      remote.sessionCnt,
      remote.visitUvNew,
      remote.stayTimeUv,
      remote.stayTimeSession,
      remote.visitDepth,
      nowIso()
    );
}

function rowFromCache(date: string, c: CachedVisit): VisitDayRow {
  return {
    date,
    visitUv: c.visit_uv,
    visitUvNew: c.visit_uv_new,
    visitPv: c.visit_pv,
    sessionCnt: c.session_cnt,
    stayTimeUv: c.stay_time_uv,
    stayTimeSession: c.stay_time_session,
    visitDepth: c.visit_depth,
  };
}

function emptyDay(date: string): VisitDayRow {
  return {
    date,
    visitUv: null,
    visitUvNew: null,
    visitPv: null,
    sessionCnt: null,
    stayTimeUv: null,
    stayTimeSession: null,
    visitDepth: null,
  };
}

/** 确保某日缓存完整（含 visit_uv_new 等）；今天及未来不写库。 */
async function ensureVisitDay(
  ymd: string,
  deps: AnalyticsDeps | undefined,
  skip: boolean
): Promise<VisitDayRow> {
  const today = shanghaiYmd();
  const yesterday = addDaysYmd(today, -1);
  if (ymd > yesterday) return emptyDay(ymd);

  const cached = readCache(ymd);
  if (cached && !cacheNeedsRefresh(cached)) {
    return rowFromCache(ymd, cached);
  }
  if (skip) {
    if (cached && cached.visit_uv != null) return rowFromCache(ymd, cached);
    return emptyDay(ymd);
  }
  const remote = await fetchOneDay(ymd, deps);
  if (remote) {
    writeCache(ymd, remote);
    const next = readCache(ymd);
    return next ? rowFromCache(ymd, next) : emptyDay(ymd);
  }
  if (cached && cached.visit_uv != null) return rowFromCache(ymd, cached);
  return emptyDay(ymd);
}

/** 近 `days` 天（含今天）：今天日活恒为空（微信 T+1）；历史日读缓存或拉取。 */
export async function loadVisitSeries(days: number, deps?: AnalyticsDeps): Promise<VisitSeries> {
  const n = days === 30 ? 30 : 7;
  const today = shanghaiYmd();
  const dates = ymdRangeInclusive(today, n);
  const skip = shouldSkipRemote(deps);
  let degraded = false;
  const series: VisitPoint[] = [];

  for (const date of dates) {
    const row = await ensureVisitDay(date, deps, skip);
    if (row.visitUv == null) {
      series.push({ date, dau: null });
      if (date <= addDaysYmd(today, -1)) degraded = true;
    } else {
      series.push({ date, dau: row.visitUv });
    }
  }

  const latest = [...series].reverse().find((p) => p.dau != null);
  return {
    series,
    latestDau: latest && latest.dau != null ? { date: latest.date, value: latest.dau } : null,
    degraded,
  };
}

function readCubeCache(key: string): string | null {
  const row = getDb()
    .prepare("SELECT payload FROM wx_cube_cache WHERE cache_key = ?")
    .get(key) as { payload?: string } | undefined;
  return row?.payload ?? null;
}

function writeCubeCache(key: string, payload: string): void {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO wx_cube_cache (cache_key, payload, fetched_at) VALUES (?, ?, ?)`
    )
    .run(key, payload, nowIso());
}

function mapPortraitBuckets(
  items: { name?: string; value?: number }[] | undefined
): { name: string; value: number }[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((x) => ({ name: String(x.name ?? ""), value: Number(x.value) || 0 }))
    .filter((x) => x.name);
}

async function loadPortrait(
  beginYmd: string,
  endYmd: string,
  deps: AnalyticsDeps | undefined,
  skip: boolean
): Promise<WxPortrait | null> {
  const key = `portrait:${beginYmd}:${endYmd}`;
  const hit = readCubeCache(key);
  if (hit) {
    try {
      return JSON.parse(hit) as WxPortrait;
    } catch {
      /* refetch */
    }
  }
  if (skip) return null;

  const compactB = beginYmd.replace(/-/g, "");
  const compactE = endYmd.replace(/-/g, "");
  const data = await postWxJson<{
    visit_uv?: {
      genders?: { name?: string; value?: number }[];
      ages?: { name?: string; value?: number }[];
      province?: { name?: string; value?: number }[];
      platforms?: { name?: string; value?: number }[];
    };
  }>(
    "https://api.weixin.qq.com/datacube/getweanalysisappiduserportrait",
    { begin_date: compactB, end_date: compactE },
    deps,
    "userportrait",
  );
  const uv = data?.visit_uv;
  if (!uv) return null;
  const provinces = mapPortraitBuckets(uv.province)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  const portrait: WxPortrait = {
    genders: mapPortraitBuckets(uv.genders),
    ages: mapPortraitBuckets(uv.ages),
    provinces,
    platforms: mapPortraitBuckets(uv.platforms),
  };
  writeCubeCache(key, JSON.stringify(portrait));
  return portrait;
}

export async function loadRetain(
  refYmd: string,
  deps: AnalyticsDeps | undefined,
  skip: boolean
): Promise<WxRetain | null> {
  const key = `retain:${refYmd}`;
  const hit = readCubeCache(key);
  if (hit) {
    try {
      const parsed = JSON.parse(hit) as WxRetain;
      if (parsed && parsed.refDate) return parsed;
    } catch {
      /* refetch */
    }
  }
  if (skip) return null;

  const compact = refYmd.replace(/-/g, "");
  const data = await postWxJson<{
    visit_uv_new?: { key?: number; value?: number }[];
  }>(
    "https://api.weixin.qq.com/datacube/getweanalysisappiddailyretaininfo",
    { begin_date: compact, end_date: compact },
    deps,
    "dailyretain",
  );
  const list = data?.visit_uv_new;
  if (!Array.isArray(list)) {
    return null;
  }
  const key1 = list.find((x) => Number(x.key) === 1);
  if (!key1 || key1.value == null) {
    return null;
  }
  const key0 = list.find((x) => Number(x.key) === 0);
  const retainCount = Number(key1.value) || 0;
  const newCount = Number(key0?.value) || 0;
  const rate = newCount > 0 ? retainCount / newCount : 0;
  const out: WxRetain = { refDate: refYmd, count: retainCount, rate };
  writeCubeCache(key, JSON.stringify(out));
  return out;
}

/** 管理端「小程序」页：趋势 + 昨日卡片 + 画像 + 前天留存。 */
export async function loadWxAdminSnapshot(
  rangeRaw: string,
  deps?: AnalyticsDeps
): Promise<WxAdminSnapshot> {
  const range: 7 | 30 = rangeRaw === "30" ? 30 : 7;
  const today = shanghaiYmd();
  const yesterday = addDaysYmd(today, -1);
  const configured = wxAnalyticsConfigured();
  const emptyReason = configured ? null : wxAnalyticsEmptyReason();
  try {
    const dayBefore = addDaysYmd(today, -2);
    const portraitBegin = addDaysYmd(yesterday, -(range - 1));
    const skip = shouldSkipRemote(deps);
    let degraded = skip;

    const dates = ymdRangeInclusive(today, range);
    const trend: VisitDayRow[] = [];
    for (const date of dates) {
      const row = await ensureVisitDay(date, deps, skip);
      trend.push(row);
      if (date <= yesterday && row.visitUv == null) degraded = true;
    }

    const yRow = trend.find((p) => p.date === yesterday) || emptyDay(yesterday);
    const portrait = await loadPortrait(portraitBegin, yesterday, deps, skip);
    const retain = await loadRetain(dayBefore, deps, skip);

    return {
      range,
      yesterday: yRow,
      trend,
      portrait,
      retain,
      degraded,
      configured,
      emptyReason,
    };
  } catch {
    return {
      range,
      yesterday: emptyDay(yesterday),
      trend: [],
      portrait: null,
      retain: null,
      degraded: true,
      configured,
      emptyReason,
    };
  }
}