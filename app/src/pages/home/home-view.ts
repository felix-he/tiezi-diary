/** 首页显示已入册日记的最近一篇和本周记载日期。 */
import type { HomeVM } from "@/contracts";
import { parseDate, shanghaiDate, weeklySavedPracticeDots } from "@/domain/date";
import { journalLocalId, journalSummary } from "@/domain/journal-view";
import { dateFacts } from "@/data/training-flow";
import { E14_HOME_VM } from "@/fixtures";
import type { JournalDocument } from "@/services/journal";

export type HomeScreenView = HomeVM & { latestPhotoRef?: string };

/** 示例模式由页面路由显式开启。 */
export function isBaselineQuery(options: Record<string, unknown> | undefined): boolean {
  const value = options?.baseline;
  return value === "1" || value === 1 || value === true;
}

/** 只按业务日期挑选最近的入册篇章，无附图时保持留白。 */
export function buildHomeViewModel(input: {
  baseline: boolean;
  entries: readonly JournalDocument[];
  now?: Date;
}): HomeScreenView {
  if (input.baseline) return E14_HOME_VM;

  const today = shanghaiDate(input.now);
  const { dateCN, dateDisplay } = dateFacts(parseDate(today));
  const days = input.entries.map((entry) => entry.threadId);
  const latest = [...input.entries].sort((a, b) => b.threadId.localeCompare(a.threadId))[0];
  const summary = latest && journalSummary(latest);
  const weekDots = weeklySavedPracticeDots(days, today);
  const closed = days.includes(today);
  return {
    dateCN, dateDisplay, sequenceNumber: 0,
    trainingStreak: { days: weekDots.filter(Boolean).length, unitLabel: "篇", label: "本周日记", note: "周一到周日", weekDots },
    latestEntrySummary: latest && summary ? {
      title: summary.title, summary: summary.summary,
      id: journalLocalId(latest.threadId),
      dateDisplay: dateFacts(parseDate(latest.threadId)).dateDisplay.split(" · ")[0],
      coachNote: "", thumbnailPhoto: null,
    } : null,
    latestPhotoRef: summary?.photoRef,
    todayEntryStatus: { state: closed ? "ready" : "empty", title: "今天这一页", hint: closed ? "已收好" : "还是空白" },
  };
}

/** 最近一篇和加载占位始终互斥。 */
export function shouldShowRecentCard(home: Pick<HomeVM, "latestEntrySummary">, skeleton = false, hidden = false): boolean {
  return !skeleton && !hidden && home.latestEntrySummary !== null;
}
