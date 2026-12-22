export type TalkSource = "home" | "timeline" | "unknown";

export type DiarySource = "home" | "timeline" | "share" | "talk" | "unknown";

export const APP_ROUTES = {
  home: "/pages/home/index",
  diary: "/pages/diary/index",
  talk: "/pages/diary/talk",
  timeline: "/pages/timeline/index",
  progress: "/pages/progress/index",
  share: "/pages/share/index",
} as const;

export function appendRouteQuery(
  route: string,
  query: Record<string, unknown> = {},
): string {
  const entries = Object.entries(query).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );
  if (!entries.length) return route;
  const suffix = entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
  return `${route}${route.includes("?") ? "&" : "?"}${suffix}`;
}

export function normalizeTalkSource(value: unknown): TalkSource {
  return value === "home" || value === "timeline" ? value : "unknown";
}

export function talkRoute(source: TalkSource = "unknown"): string {
  return appendRouteQuery(APP_ROUTES.talk, { from: source });
}

export function talkReturnRoute(source: TalkSource): string {
  return source === "timeline" ? APP_ROUTES.timeline : APP_ROUTES.home;
}

export function talkBackLabel(source: TalkSource): string {
  return source === "timeline" ? "‹ 训练册" : "‹ 今天";
}

export function normalizeDiarySource(value: unknown): DiarySource {
  return value === "home" || value === "timeline" || value === "share" || value === "talk"
    ? value
    : "unknown";
}

export function diaryActiveTab(
  source: DiarySource,
): "home" | "timeline" {
  return source === "timeline" || source === "share" ? "timeline" : "home";
}

export function diaryReturnRoute(source: DiarySource): string {
  return source === "timeline" || source === "share"
    ? APP_ROUTES.timeline
    : APP_ROUTES.home;
}

export function diaryBackLabel(source: DiarySource): string {
  return source === "timeline" || source === "share" ? "‹ 训练册" : "‹ 今天";
}

export function diaryRoute(
  entryId: string,
  options: { source?: DiarySource; via?: string; baseline?: boolean } = {},
): string {
  return appendRouteQuery(APP_ROUTES.diary, {
    entryId,
    baseline: options.baseline ? "1" : undefined,
    from: options.source,
    via: options.via,
  });
}
