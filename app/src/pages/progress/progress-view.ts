/** 进步页由正式 Markdown 日记和设计样例生成。 */
import type {
  FourWeekVolumeBar,
  ProgressVM,
  PenStyle,
  WeeklyFrequencyBar,
} from "@/contracts";
import {
  addDays,
  shanghaiDate,
  computeStreak,
  mondayOfWeekContaining,
  weekdayLabel,
  weeklySavedPracticeCount,
} from "@/domain/date";
import { journalVolumeKg } from "@/domain/journal-view";
import type { JournalDocument } from "@/services/journal";
import { E14_PROGRESS_VM } from "@/fixtures";
import { isBaselineQuery } from "@/pages/home/home-view";
import {
  normalizeScreenQueryState,
  screenQueryOverridesBaseline,
  type ScreenQueryState,
} from "@/pages/screen-query-state";

export { isBaselineQuery };
export {
  normalizeScreenQueryState as normalizeProgressScreenState,
  screenQueryOverridesBaseline,
  type ScreenQueryState,
};

export const PROGRESS_EMPTY_CHART_NOTE = "还没有可画的起伏。";
export const PROGRESS_ERROR_COPY = "进步这页暂时没算出来。";
export const PROGRESS_ERROR_RETRY = "再算一次";

const WEEK_DAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"] as const;
const CAPACITY_LABELS = ["三周前", "两周前", "上周", "本周"] as const;
const BASELINE_BAR_PX = 6;
const WEEK_ACTIVE_BAR_PX = 26;
const CAPACITY_MAX_BAR_PX = 55;

export interface BuildProgressViewInput {
  baseline: boolean;
  entries: readonly JournalDocument[];
  now?: Date;
  penStyle?: PenStyle;
  fixtureState?: ScreenQueryState | null;
}

export interface ProgressFixtureFlags {
  readonly fixtureState: ScreenQueryState | null;
  readonly showMetricSkeleton: boolean;
  readonly showChartSkeleton: boolean;
  readonly stateBannerCopy: string | null;
  readonly stateBannerAction: string | null;
}

/** 根据读取状态决定图表和重试反馈。 */
export function progressFixtureFlags(
  state: ScreenQueryState | null,
): ProgressFixtureFlags {
  if (!state) {
    return {
      fixtureState: null,
      showMetricSkeleton: false,
      showChartSkeleton: false,
      stateBannerCopy: null,
      stateBannerAction: null,
    };
  }
  if (state === "loading") {
    return {
      fixtureState: "loading",
      showMetricSkeleton: true,
      showChartSkeleton: true,
      stateBannerCopy: null,
      stateBannerAction: null,
    };
  }
  if (state === "error") {
    return {
      fixtureState: "error",
      showMetricSkeleton: false,
      showChartSkeleton: false,
      stateBannerCopy: PROGRESS_ERROR_COPY,
      stateBannerAction: PROGRESS_ERROR_RETRY,
    };
  }
  return {
    fixtureState: "empty",
    showMetricSkeleton: false,
    showChartSkeleton: false,
    stateBannerCopy: null,
    stateBannerAction: null,
  };
}

/** 加载时占位条隐藏统计正文。 */
export function shouldShowProgressWeeklyFrequencyNote(
  flags: Pick<ProgressFixtureFlags, "showChartSkeleton">,
): boolean {
  return !flags.showChartSkeleton;
}

type ProgressView = ProgressVM & { capacityVolumes?: readonly (number | undefined)[] };

/** 本周每个业务日期最多计一篇正式日记。 */
function buildWeeklyBars(monday: string, days: readonly string[]): WeeklyFrequencyBar[] {
  return WEEK_DAY_LABELS.map((dayLabel, index) => {
    const active = days.includes(addDays(monday, index));
    return { dayLabel, heightSourcePx: active ? WEEK_ACTIVE_BAR_PX : BASELINE_BAR_PX, active };
  });
}

/** 某周日记缺少明确的总容量时，整周容量显示未知。 */
function buildCapacity(monday: string, entries: readonly JournalDocument[]): Pick<ProgressView, "capacityBars" | "capacityVolumes"> {
  const volumes = CAPACITY_LABELS.map((_label, index) => {
    const first = addDays(monday, (index - 3) * 7);
    const last = addDays(first, 6);
    const week = entries.filter((entry) => entry.threadId >= first && entry.threadId <= last);
    if (!week.length) return;
    let total = 0;
    for (const entry of week) {
      const volume = entry.excluded ? undefined : journalVolumeKg(entry.markdown);
      if (volume === undefined) return;
      total += volume;
    }
    return Number.isFinite(total) ? total : undefined;
  });
  const max = Math.max(1, ...volumes.map((value) => value ?? 0));
  const capacityBars: FourWeekVolumeBar[] = CAPACITY_LABELS.map((label, index) => {
    const volume = volumes[index];
    return { label, heightSourcePx: volume === undefined ? 0 : Math.round(BASELINE_BAR_PX + volume / max * (CAPACITY_MAX_BAR_PX - BASELINE_BAR_PX)), active: index === 3 && volume !== undefined };
  });
  return { capacityBars, capacityVolumes: volumes };
}

/** 保留页面版式、代笔选项和版本文案。 */
function shellFromFixture(): ProgressView {
  return {
    caption: E14_PROGRESS_VM.caption,
    captionRight: E14_PROGRESS_VM.captionRight,
    title: E14_PROGRESS_VM.title,
    seal: E14_PROGRESS_VM.seal,
    weekCount: 0,
    streakDays: 0,
    weeklyFrequencyLabel: PROGRESS_EMPTY_CHART_NOTE,
    weeklyBars: WEEK_DAY_LABELS.map((dayLabel) => ({ dayLabel, heightSourcePx: BASELINE_BAR_PX, active: false })),
    capacityLabel: E14_PROGRESS_VM.capacityLabel,
    capacityNote: E14_PROGRESS_VM.capacityNote,
    capacityBars: CAPACITY_LABELS.map((label) => ({ label, heightSourcePx: BASELINE_BAR_PX, active: false })),
    penStyleLabel: E14_PROGRESS_VM.penStyleLabel,
    penStyleNote: E14_PROGRESS_VM.penStyleNote,
    penStyles: E14_PROGRESS_VM.penStyles,
    defaultPenStyle: E14_PROGRESS_VM.defaultPenStyle,
    declarations: E14_PROGRESS_VM.declarations,
    declarationNote: E14_PROGRESS_VM.declarationNote,
    versionLabel: E14_PROGRESS_VM.versionLabel,
  };
}

/** 派生值随 Markdown 版本重建，示例路由仍使用设计稿。 */
export function buildProgressViewModel(input: BuildProgressViewInput): ProgressView {
  if (input.baseline && !input.fixtureState && !input.penStyle) return E14_PROGRESS_VM;
  if (input.fixtureState === "loading" || input.fixtureState === "error" || (input.baseline && !input.fixtureState)) {
    return { ...E14_PROGRESS_VM, defaultPenStyle: input.penStyle ?? E14_PROGRESS_VM.defaultPenStyle };
  }
  const today = shanghaiDate(input.now);
  const monday = mondayOfWeekContaining(today);
  const end = addDays(monday, 6);
  const entries = input.fixtureState === "empty" ? [] : input.entries;
  const days = [...new Set(entries.map((entry) => entry.threadId))].sort();
  const week = days.filter((day) => day >= monday && day <= end);
  const capacity = buildCapacity(monday, entries);
  return {
    ...shellFromFixture(),
    ...capacity,
    defaultPenStyle: input.penStyle ?? E14_PROGRESS_VM.defaultPenStyle,
    weekCount: weeklySavedPracticeCount(week, today),
    streakDays: computeStreak(days, today),
    weeklyFrequencyLabel: week.map(weekdayLabel).join(" · ") || PROGRESS_EMPTY_CHART_NOTE,
    weeklyBars: buildWeeklyBars(monday, week),
    capacityNote: capacity.capacityVolumes?.some((volume) => volume !== undefined) ? "汇总日记中明确记载的总容量" : "日记中暂无可确认的周总容量",
  };
}
