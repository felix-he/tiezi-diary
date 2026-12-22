import type {
  DiaryDraft,
  ShareStatsRow,
  TrainingEntry,
  TrainingEntrySummary,
} from "@/contracts";
import { E14_PHOTO_IDS, photoAssetById } from "./photo-assets";
import { deepFreeze } from "./freeze";

export const E14_OCCURRED_AT = "2026-11-13T21:41:00+08:00";

export const E14_TRAINING_ENTRY: TrainingEntry = deepFreeze({
  id: "e14",
  userId: "u-fixture",
  occurredAt: E14_OCCURRED_AT,
  timezone: "Asia/Shanghai",
  dateCN: "十一月十三日",
  dateDisplay: "11月13日 · 周四",
  monthKey: "2026-11",
  monthLabel: "11月",
  monthEn: "NOV",
  sequenceNumber: 14,
  streakDays: 14,
  streakLabel: null,
  isToday: true,
  status: "ready",
  title: "深蹲 60 公斤，比上周稳",
  summary: "5 组 × 5 次 · 最后一组有点抖 · 铁子说：抖就对了",
  bodyParagraphs: [
    "今天把杠铃加到了 60 公斤。5 组 × 5 次，一组没少，一组没让。",
    "最后一组站起来的时候，腿在抖。扶了一下架子，深呼吸，还是自己站住了。",
    "收拾包的时候才发现健身房快关门了。深夜的铁馆就剩我一个人，不孤独，反而踏实——这一页写完，今天就算圆满。",
  ],
  movement: "杠铃深蹲",
  weightKg: 60,
  weightUserSet: true,
  sets: 5,
  reps: 5,
  setScheme: "5 组 × 5 次",
  volumeKg: 4120,
  durationMinutes: 52,
  coachNote: "抖就对了。站住的那一下，力气就长在身上了。",
  shareQuote: "60 公斤的最后一组，腿在抖，但我站住了",
  photoIds: E14_PHOTO_IDS,
  recognitionId: null,
  diaryRevision: 1,
  createdAt: E14_OCCURRED_AT,
  updatedAt: E14_OCCURRED_AT,
  syncState: "synced",
  clientRequestId: "fixture-e14-save",
});

export const E14_DIARY_DRAFT: DiaryDraft = deepFreeze({
  id: "draft-e14",
  entryId: E14_TRAINING_ENTRY.id,
  generationState: "ready",
  title: E14_TRAINING_ENTRY.title,
  bodyParagraphs: E14_TRAINING_ENTRY.bodyParagraphs,
  shareQuote: E14_TRAINING_ENTRY.shareQuote,
  coachNote: E14_TRAINING_ENTRY.coachNote,
  source: "generated",
  penStyle: "gentle",
  revision: E14_TRAINING_ENTRY.diaryRevision,
  updatedAt: E14_TRAINING_ENTRY.updatedAt,
  saveState: "clean",
});

/** 时间线五条记录只使用规格冻结的摘要，不为历史记录虚构训练数据。 */
export const TRAINING_ENTRY_SUMMARIES: readonly TrainingEntrySummary[] = deepFreeze([
  {
    id: "e14",
    monthKey: "2026-11",
    monthLabel: "11月",
    monthEn: "NOV",
    dateCN: "十一月十三日",
    dateDisplay: "11月13日 · 周四",
    stamp: "第 14 练",
    dateChip: "今天",
    title: "深蹲 60 公斤，比上周稳",
    summary: "5 组 × 5 次 · 最后一组有点抖 · 铁子说：抖就对了",
    photoId: "p-e14-main",
    isToday: true,
  },
  {
    id: "e13",
    monthKey: "2026-11",
    monthLabel: "11月",
    monthEn: "NOV",
    dateCN: "十一月十一日",
    dateDisplay: "11月11日 · 周二",
    stamp: "连续第 3 练",
    dateChip: "连续第 3 练",
    title: "哑铃弯举 12 公斤 × 10",
    summary: "手臂有点酸 · 连续第 3 练",
    photoId: "p-e13-main",
    isToday: false,
  },
  {
    id: "e1026",
    monthKey: "2026-10",
    monthLabel: "10月",
    monthEn: "OCT",
    dateCN: "十月二十六日",
    dateDisplay: "10月26日 · 周日",
    stamp: "10.26",
    dateChip: "10.26",
    title: "卧推架，第一次觉得亲切",
    summary: "空杆也认真做完每一组 · 铁子说：架子记住了你",
    photoId: "p-e1026-main",
    isToday: false,
  },
  {
    id: "e1019",
    monthKey: "2026-10",
    monthLabel: "10月",
    monthEn: "OCT",
    dateCN: "十月十九日",
    dateDisplay: "10月19日 · 周日",
    stamp: "10.19",
    dateChip: "10.19",
    title: "认识了蝴蝶机",
    summary: "第一天动作生疏 · 但坐上去就是了",
    photoId: "p-e1019-main",
    isToday: false,
  },
  {
    id: "e1005",
    monthKey: "2026-10",
    monthLabel: "10月",
    monthEn: "OCT",
    dateCN: "十月五日",
    dateDisplay: "10月5日 · 周日",
    stamp: "10.05",
    dateChip: "10.05",
    title: "第一次走进铁馆",
    summary: "先拍了一张照片 · 然后就没有然后了（练起来了）",
    photoId: "p-e1005-main",
    isToday: false,
  },
]);

export const E14_SHARE_QUOTE = "60 公斤的最后一组，腿在抖，但我站住了";

export const E14_SHARE_QUOTE_LINES: readonly [string, string] = deepFreeze([
  "60 公斤的最后一组，",
  "腿在抖，但我站住了",
]);

export const E14_SHARE_STATS_ROWS: readonly ShareStatsRow[] = deepFreeze([
  { key: "movement", label: "动作", value: "杠铃深蹲" },
  { key: "weight", label: "配重", value: "60 公斤" },
  { key: "sets", label: "组次", value: "5 组 × 5 次" },
  { key: "volume", label: "容量", value: "4,120 kg" },
  { key: "duration", label: "时长", value: "52 分钟" },
]);

export const E14_SHARE_INLINE_STATS_TEXT =
  "60 公斤 × 5 组 × 5 次 · 容量 4,120 kg · 52 分钟";

export const E14_SHARE_FOOTER_LEFT = "由铁子代笔 · 无水印";
export const E14_SHARE_FOOTER_RIGHT = "发朋友圈，就这一张";

export const E14_DIARY_PHOTO_ASSETS = deepFreeze(
  E14_TRAINING_ENTRY.photoIds.map((id) => photoAssetById(id))
);
