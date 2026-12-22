/** 按上海业务月组织示例和正式日记列表。 */
import type { TimelineGroupVM } from "@/contracts";
import { shanghaiDate, parseDate, formatWeeklyPracticeSealText, weeklySavedPracticeCount } from "@/domain/date";
import { dateFacts } from "@/data/training-flow";
import { journalLocalId, journalSummary } from "@/domain/journal-view";
import type { JournalDocument } from "@/services/journal";
import type { ScreenQueryState } from "@/pages/screen-query-state";
export { isBaselineQuery as isTimelineBaselineQuery } from "@/pages/home/home-view";
export { normalizeScreenQueryState as normalizeTimelineScreenState, screenQueryOverridesBaseline, type ScreenQueryState } from "@/pages/screen-query-state";

export const TIMELINE_EMPTY_FOOTER = "册底还空着，从今天这一页开始。";
export const TIMELINE_ARCHIVE_FOOTER = "更早的一页，都收在册底。";
export const TIMELINE_ERROR_COPY = "训练册暂时没翻开。";
export const TIMELINE_ERROR_RETRY = "重新翻开";
export const TIMELINE_PHOTO_DISPLAY_ROTATIONS_DEG = [-1.4, 1.2, -1.1, 1.4, -1.3] as const;

/** 相纸依整册展示顺序循环采用设计稿中的倾斜角。 */
export function timelinePhotoDisplayRotationDeg(index: number): number {
  const rotations = TIMELINE_PHOTO_DISPLAY_ROTATIONS_DEG;
  return rotations[((index % rotations.length) + rotations.length) % rotations.length];
}

/** 计算各月第一篇在整册中的序号。 */
export function timelineGroupOffsets(groups: readonly { entries: readonly unknown[] }[]): number[] {
  let offset = 0;
  return groups.map((group) => {
    const start = offset;
    offset += group.entries.length;
    return start;
  });
}

type TimelineRow = Pick<TimelineGroupVM["entries"][number], "id" | "dateDisplay" | "stamp" | "dateChip" | "title" | "summary" | "todayState"> & {
  photoRef?: string;
  fixturePhoto?: TimelineGroupVM["entries"][number]["thumbnail"];
};

export type TimelineScreenMode = "baseline" | "empty" | "normal" | "loading" | "error";

export interface TimelineViewModel {
  mode: TimelineScreenMode;
  streakSealText: string;
  groups: { monthLabel: string; monthEn: string; entries: TimelineRow[] }[];
  footerCopy: string;
  showMonthGroups: boolean;
  showEntrySkeleton: boolean;
  showArchiveFooter: boolean;
  stateAction: string | null;
}

/** 按业务月倒序生成条目。有跨年记录时显示年份。 */
function journalTimelineGroups(entries: readonly JournalDocument[], today: string): TimelineViewModel["groups"] {
  const groups = new Map<string, TimelineViewModel["groups"][number]>();
  const multipleYears = new Set(entries.map((entry) => entry.threadId.slice(0, 4))).size > 1;
  for (const entry of [...entries].sort((a, b) => b.threadId.localeCompare(a.threadId))) {
    const facts = dateFacts(parseDate(entry.threadId));
    const group = groups.get(facts.monthKey) ?? {
      monthLabel: multipleYears ? entry.threadId.slice(0, 4) + "年" + facts.monthLabel : facts.monthLabel,
      monthEn: facts.monthEn, entries: [],
    };
    group.entries.push({
      ...journalSummary(entry), id: journalLocalId(entry.threadId), dateDisplay: facts.dateDisplay,
      stamp: "", dateChip: "",
      todayState: entry.threadId === today ? "today" : "past",
    });
    groups.set(facts.monthKey, group);
  }
  return [...groups.values()];
}

/** 按读取状态提供互斥的占位、错误和正式列表。 */
export function buildTimelineViewModel(input: {
  baseline: boolean;
  entries: readonly JournalDocument[];
  baselineGroups: readonly TimelineGroupVM[];
  fixtureState?: ScreenQueryState | null;
  now?: Date;
}): TimelineViewModel {
  const mode = input.fixtureState ?? (input.baseline ? "baseline" : input.entries.length ? "normal" : "empty");
  const today = shanghaiDate(input.now);
  const groups = mode === "normal" ? journalTimelineGroups(input.entries, today) :
    mode === "baseline" ? input.baselineGroups.map((group) => ({
      ...group, entries: group.entries.map((entry) => ({ ...entry, fixturePhoto: entry.thumbnail })),
    })) : [];
  const count = mode === "normal" ? weeklySavedPracticeCount(input.entries.map((entry) => entry.threadId), today) : 0;
  return {
    mode, groups,
    streakSealText: mode === "baseline" ? formatWeeklyPracticeSealText(14) : `本周 ${count} 篇`,
    footerCopy: mode === "empty" ? TIMELINE_EMPTY_FOOTER : mode === "error" ? TIMELINE_ERROR_COPY : TIMELINE_ARCHIVE_FOOTER,
    showMonthGroups: groups.length > 0,
    showEntrySkeleton: mode === "loading",
    showArchiveFooter: mode !== "loading",
    stateAction: mode === "error" ? TIMELINE_ERROR_RETRY : null,
  };
}
