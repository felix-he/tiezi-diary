import { deepFreeze } from "./freeze";
import {
  E14_CAPTURE_RECOGNITION,
  E14_CHAT_FAILED_REQUEST_ID,
  E14_CHAT_LABELS,
  E14_CHAT_REPLIES,
  E14_CHAT_STATE_MESSAGES,
  E14_CHAT_SEED,
  E14_DIARY_DRAFT,
  E14_SHARE_CARD_FILE_VM,
  E14_SHARE_CARD_LETTER_VM,
  E14_SHARE_CARD_VMS,
  E14_DIARY_VM,
  E14_HOME_VM,
  E14_PROGRESS_VM,
  E14_TIMELINE_VM,
  E14_TRAINING_ENTRY,
  PHOTO_ASSETS,
  PHOTO_ASSET_SOURCE_MAP,
  TRAINING_ENTRY_SUMMARIES,
} from "./public";

export * from "./canonical";
export * from "./capture-chat";
export * from "./freeze";
export * from "./photo-assets";
export * from "./view-models";

/** 代表屏演示数据的只读入口。 */
export const USER_UI_01_FIXTURE = deepFreeze({
  entry: E14_TRAINING_ENTRY,
  diaryDraft: E14_DIARY_DRAFT,
  entrySummaries: TRAINING_ENTRY_SUMMARIES,
  photoAssets: PHOTO_ASSETS,
  photoAssetSourceMap: PHOTO_ASSET_SOURCE_MAP,
  captureRecognition: E14_CAPTURE_RECOGNITION,
  chatSeed: E14_CHAT_SEED,
  chatReplies: E14_CHAT_REPLIES,
  chatLabels: E14_CHAT_LABELS,
  chatStateMessages: E14_CHAT_STATE_MESSAGES,
  chatFailedRequestId: E14_CHAT_FAILED_REQUEST_ID,
  homeVM: E14_HOME_VM,
  progressVM: E14_PROGRESS_VM,
  diaryVM: E14_DIARY_VM,
  timelineVM: E14_TIMELINE_VM,
  shareCardVMs: E14_SHARE_CARD_VMS,
  shareCardLetterVM: E14_SHARE_CARD_LETTER_VM,
  shareCardFileVM: E14_SHARE_CARD_FILE_VM,
});
