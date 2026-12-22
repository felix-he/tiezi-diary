import type {
  DiaryVM,
  HomeVM,
  ProgressVM,
  ShareCardVM,
  TimelineEntryVM,
  TimelineVM,
} from "@/contracts";
import {
  E14_DIARY_PHOTO_ASSETS,
  E14_SHARE_FOOTER_LEFT,
  E14_SHARE_FOOTER_RIGHT,
  E14_SHARE_INLINE_STATS_TEXT,
  E14_SHARE_QUOTE,
  E14_SHARE_QUOTE_LINES,
  E14_SHARE_STATS_ROWS,
  E14_TRAINING_ENTRY,
  TRAINING_ENTRY_SUMMARIES,
} from "./canonical";
import { photoAssetById } from "./photo-assets";
import { deepFreeze } from "./freeze";

export const E14_HOME_VM: HomeVM = deepFreeze({
  dateCN: E14_TRAINING_ENTRY.dateCN,
  dateDisplay: E14_TRAINING_ENTRY.dateDisplay,
  sequenceNumber: E14_TRAINING_ENTRY.sequenceNumber,
  trainingStreak: {
    days: E14_TRAINING_ENTRY.streakDays,
    unitLabel: "练",
    label: "本周",
    note: "周一到周日",
    weekDots: [false, true, false, true, false, false, false],
  },
  latestEntrySummary: {
    id: "e13",
    dateDisplay: "11月11日",
    title: "哑铃弯举 12 公斤 × 10",
    summary: "手臂有点酸 · 连续第 3 练",
    coachNote: "铁子：酸说明它们醒了。",
    thumbnailPhoto: photoAssetById("p-e13-main"),
  },
  todayEntryStatus: {
    state: "empty",
    title: "今天这一页",
    hint: "还是空白",
  },
});

export const E14_DIARY_VM: DiaryVM = deepFreeze({
  entry: E14_TRAINING_ENTRY,
  visibleParagraphs: E14_TRAINING_ENTRY.bodyParagraphs,
  photos: E14_DIARY_PHOTO_ASSETS,
  coachNote: E14_TRAINING_ENTRY.coachNote,
  editEnabled: true,
  saveState: "clean",
});

const timelineEntries: readonly TimelineEntryVM[] = TRAINING_ENTRY_SUMMARIES.map(
  (summary) => ({
    id: summary.id,
    dateCN: summary.dateCN,
    dateDisplay: summary.dateDisplay,
    stamp: summary.stamp,
    dateChip: summary.dateChip,
    title: summary.title,
    summary: summary.summary,
    photoId: summary.photoId,
    isToday: summary.isToday,
    thumbnail: photoAssetById(summary.photoId),
    todayState: summary.isToday ? "today" : "past",
  })
);

export const E14_TIMELINE_VM: TimelineVM = deepFreeze({
  groups: [
    {
      monthLabel: "11月",
      monthEn: "NOV",
      entries: timelineEntries.filter((entry) =>
        ["e14", "e13"].includes(entry.id)
      ),
    },
    {
      monthLabel: "10月",
      monthEn: "OCT",
      entries: timelineEntries.filter((entry) =>
        ["e1026", "e1019", "e1005"].includes(entry.id)
      ),
    },
  ],
});

const sharedShareFacts = {
  entryId: E14_TRAINING_ENTRY.id,
  entryRevision: E14_TRAINING_ENTRY.diaryRevision,
  entryDateCN: E14_TRAINING_ENTRY.dateCN,
  entryDateDisplay: E14_TRAINING_ENTRY.dateDisplay,
  sequenceNumber: E14_TRAINING_ENTRY.sequenceNumber,
  mainPhoto: photoAssetById("p-share-hero"),
  smallPhotos: [
    photoAssetById("p-e14-equipment"),
    photoAssetById("p-e14-gym"),
  ] as const,
  quote: E14_SHARE_QUOTE,
  quoteLines: E14_SHARE_QUOTE_LINES,
  statsRows: E14_SHARE_STATS_ROWS,
  inlineStatsText: E14_SHARE_INLINE_STATS_TEXT,
  footerLeft: E14_SHARE_FOOTER_LEFT,
  footerRight: E14_SHARE_FOOTER_RIGHT,
};

export const E14_SHARE_CARD_LETTER_VM: ShareCardVM = deepFreeze({
  ...sharedShareFacts,
  template: "letter",
});

export const E14_SHARE_CARD_FILE_VM: ShareCardVM = deepFreeze({
  ...sharedShareFacts,
  template: "file",
});

/** 双模板只允许 template 不同；事实字段共享同一对象引用。 */
export const E14_SHARE_CARD_VMS: readonly [ShareCardVM, ShareCardVM] = deepFreeze([
  E14_SHARE_CARD_LETTER_VM,
  E14_SHARE_CARD_FILE_VM,
]);

export const E14_PROGRESS_VM: ProgressVM = deepFreeze({
  caption: "我的 · 进步",
  captionRight: "不喊数字",
  title: "慢慢变强",
  seal: "轻 统 计",
  weekCount: 2,
  streakDays: 14,
  weeklyFrequencyLabel: "周二 · 周四",
  weeklyBars: [
    { dayLabel: "一", heightSourcePx: 6, active: false },
    { dayLabel: "二", heightSourcePx: 26, active: true },
    { dayLabel: "三", heightSourcePx: 6, active: false },
    { dayLabel: "四", heightSourcePx: 35, active: true },
    { dayLabel: "五", heightSourcePx: 6, active: false },
    { dayLabel: "六", heightSourcePx: 6, active: false },
    { dayLabel: "日", heightSourcePx: 6, active: false },
  ],
  capacityLabel: "容量 · 近四周",
  capacityNote: "方向对，就行",
  capacityBars: [
    { label: "四周前", heightSourcePx: 19, active: false },
    { label: "三周前", heightSourcePx: 29, active: false },
    { label: "两周前", heightSourcePx: 38, active: false },
    { label: "本周", heightSourcePx: 55, active: true },
  ],
  penStyleLabel: "代笔风格",
  penStyleNote: "选中即换口吻",
  penStyles: [
    {
      id: "gentle",
      label: "温柔搭子",
      note: "抖就对了。站住的那一下，力气就长在身上了。",
    },
    {
      id: "sharp",
      label: "毒舌教练",
      note: "抖成这样还想加重？行，明天先让它抖够本。",
    },
    {
      id: "quiet",
      label: "安静记录",
      note: "第 14 练 · 60 公斤 × 5 组 × 5 次 · 腿在抖，站住了。",
    },
  ],
  defaultPenStyle: "gentle",
  declarations: ["无广告", "无课程", "无社区"],
  declarationNote: "界面上没有的东西，也是设计。",
  versionLabel: "TIEZI JOURNAL · 手账时间线 · v5",
});

