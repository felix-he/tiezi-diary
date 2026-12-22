import { deepFreeze } from "./freeze";

export type CaptureReviewState = "empty" | "normal" | "loading" | "error";

export type ChatMessageDeliveryState = "sent" | "sending" | "failed";

export type ChatPageState = "normal" | "empty" | "loading" | "error" | "sending" | "send-error";

export interface ChatFixtureMessage {
  readonly id: string;
  readonly role: "tiezi" | "user";
  readonly text: string;
  readonly clientRequestId?: string;
  readonly deliveryState?: ChatMessageDeliveryState;
}

export const E14_CAPTURE_RECOGNITION = deepFreeze({
  movement: "杠铃深蹲",
  movementOptions: ["杠铃深蹲", "杠铃硬拉", "器械腿举"],
  weightKg: 60,
  setPresets: [
    { id: "5x5", label: "5 组 × 5 次" },
    { id: "4x8", label: "4 组 × 8 次" },
    { id: "3x8", label: "3 组 × 8 次" },
  ],
  defaultSetPresetId: "5x5",
  focusLabel: "已对焦 · 杠铃与片数可见",
  loadingLabel: "铁子正在看这张照片…",
  errorLabel: "这张没看清，照片还在。",
  recoveryLabel: "重新识别",
  emptyHint: "拍一张器械照就好",
  editableHint: "拍得再歪也认得 · 认错了点一下就改",
  confirmLabel: "确认，写日记",
  confirmHint: "AI 替你写成第一人称的一篇 · 你只管练",
});

export const E14_CHAT_SEED: readonly ChatFixtureMessage[] = deepFreeze([
  { id: "e14-chat-seed-01", role: "tiezi", text: "练完这顿，字我替你收进册子了。" },
  { id: "e14-chat-seed-02", role: "user", text: "最后一组真的很抖。" },
  { id: "e14-chat-seed-03", role: "tiezi", text: "抖就对了。站住那一下，力气才长在身上。" },
  { id: "e14-chat-seed-04", role: "user", text: "明天还练吗？" },
  { id: "e14-chat-seed-05", role: "tiezi", text: "想歇就歇一天，日程我来挪……我不催。" },
]);

export const E14_CHAT_FAILED_REQUEST_ID = "e14-chat-failed-01";

export const E14_CHAT_STATE_MESSAGES: Readonly<
  Record<Exclude<ChatPageState, "normal">, readonly ChatFixtureMessage[]>
> = deepFreeze({
  empty: [],
  loading: [],
  error: [],
  sending: [
    E14_CHAT_SEED[3],
    E14_CHAT_SEED[4],
    {
      id: "e14-chat-sending-user",
      role: "user" as const,
      text: "明天也替我留一页。",
      clientRequestId: "e14-chat-sending-01",
      deliveryState: "sending" as const,
    },
    {
      id: "e14-chat-sending-placeholder",
      role: "tiezi" as const,
      text: "铁子正在想…",
      clientRequestId: "e14-chat-sending-01",
      deliveryState: "sending" as const,
    },
  ],
  "send-error": [
    E14_CHAT_SEED[3],
    E14_CHAT_SEED[4],
    {
      id: "e14-chat-failed-user",
      role: "user" as const,
      text: "明天也替我留一页。",
      clientRequestId: E14_CHAT_FAILED_REQUEST_ID,
      deliveryState: "failed" as const,
    },
  ],
});
export const E14_CHAT_LABELS = deepFreeze({
  thinking: "铁子正在想…",
  failed: "没送到",
  retry: "再送一次",
  emptyTitle: "页边还很安静。",
  emptyHint: "写一句，铁子会接住。",
  loading: "正在翻这段页边…",
  error: "这段页边没读到。",
  errorRetry: "再读一次",
});
export const E14_CHAT_REPLIES: readonly string[] = deepFreeze([
  "收到，字我先记下。",
  "这条我抄在页边了。",
  "好，册子里见。",
]);




