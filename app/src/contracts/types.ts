/** USER-UI-01 前端契约：纯类型，无运行时依赖。 */
export type IsoDateTime = string;

export type TrainingEntryStatus =
  | "draft"
  | "processing"
  | "ready"
  | "saved"
  | "sync_failed";

export type TrainingSyncState = "local" | "pending" | "synced" | "failed";
/** 正文出自谁：用户手改为 human，模型写的为 model。 */
export type TrainingTextSource = "human" | "model";
export type PhotoAssetRole =
  | "capture_preview"
  | "primary"
  | "gallery"
  | "share_hero";
export type PhotoSource = "camera" | "album" | "remote";
export type PhotoUploadState = "local" | "uploading" | "uploaded" | "failed";
export type PenStyle = "gentle" | "sharp" | "quiet";
export type ShareTemplate = "letter" | "file";

export interface TrainingEntry {
  id: string;
  businessDate?: string;
  userId: string;
  occurredAt: IsoDateTime;
  timezone: string;
  dateCN: string;
  dateDisplay: string;
  monthKey: string;
  monthLabel: string;
  monthEn: string;
  sequenceNumber: number;
  streakDays: number;
  streakLabel: string | null;
  isToday: boolean;
  status: TrainingEntryStatus;
  title: string;
  summary: string;
  bodyParagraphs: readonly string[];
  movement: string;
  /** null = 未填（待补）；0 = 用户确认的徒手。 */
  weightKg: number | null;
  /** 用户或识别明确写过重量后为 true。 */
  weightUserSet: boolean;
  sets: number | null;
  reps: number | null;
  setScheme: string;
  volumeKg: number | null;
  durationMinutes: number | null;
  coachNote: string | null;
  shareQuote: string | null;
  photoIds: readonly string[];
  recognitionId: string | null;
  diaryRevision: number;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  syncState: TrainingSyncState;
  clientRequestId: string;
  /** 云端日记主键；第二次保存走 PUT。 */
  serverId?: number;
  /** 缺省按模型写的算；为 human 时聊着写请服务端别重写正文。 */
  textSource?: TrainingTextSource;
}

export interface PhotoAsset {
  id: string;
  entryId: string;
  role: PhotoAssetRole;
  originalUrl: string;
  previewUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  caption: string | null;
  altText: string;
  sortOrder: number;
  rotationDeg: number;
  source: PhotoSource;
  uploadState: PhotoUploadState;
  checksum: string;
}

export interface TrainingEntrySummary {
  id: string;
  monthKey: string;
  monthLabel: string;
  monthEn: string;
  dateCN: string;
  dateDisplay: string;
  stamp: string;
  dateChip: string;
  title: string;
  summary: string;
  photoId: string;
  isToday: boolean;
}

export type TodayEntryDisplayState = "empty" | "ready" | "loading" | "error";

export interface HomeVM {
  dateCN: string;
  dateDisplay: string;
  sequenceNumber: number;
  trainingStreak: {
    days: number;
    unitLabel: string;
    label: string;
    note: string;
    weekDots: readonly boolean[];
  };
  latestEntrySummary: {
    id: string;
    dateDisplay: string;
    title: string;
    summary: string;
    coachNote: string;
    thumbnailPhoto: PhotoAsset | null;
  } | null;
  todayEntryStatus: {
    state: TodayEntryDisplayState;
    title: string;
    hint: string;
  };
}

export type DiarySaveState =
  | "clean"
  | "dirty"
  | "saving"
  | "saved"
  | "failed";

export interface DiaryVM {
  entry: TrainingEntry;
  visibleParagraphs: readonly string[];
  photos: readonly PhotoAsset[];
  coachNote: string | null;
  editEnabled: boolean;
  saveState: DiarySaveState;
}

export type TimelineTodayState = "today" | "just_saved" | "past";

export interface TimelineEntryVM
  extends Omit<TrainingEntrySummary, "monthKey" | "monthLabel" | "monthEn"> {
  thumbnail: PhotoAsset;
  todayState: TimelineTodayState;
}

export interface TimelineGroupVM {
  monthLabel: string;
  monthEn: string;
  entries: readonly TimelineEntryVM[];
}

export interface TimelineVM {
  groups: readonly TimelineGroupVM[];
}

export interface ShareStatsRow {
  key: "movement" | "weight" | "sets" | "volume" | "duration";
  label: string;
  value: string;
}

export interface ShareCardVM {
  entryId: string;
  entryRevision: number;
  template: ShareTemplate;
  entryDateCN: string;
  entryDateDisplay: string;
  sequenceNumber: number;
  mainPhoto: PhotoAsset;
  smallPhotos: readonly PhotoAsset[];
  quote: string;
  quoteLines: readonly [string] | readonly [string, string];
  statsRows: readonly ShareStatsRow[];
  inlineStatsText: string;
  footerLeft: string;
  footerRight: string;
}

export type DiaryGenerationState =
  | "idle"
  | "streaming"
  | "ready"
  | "fallback"
  | "failed";

export interface DiaryDraft {
  id: string;
  entryId: string;
  generationState: DiaryGenerationState;
  title: string;
  bodyParagraphs: readonly string[];
  shareQuote: string | null;
  coachNote: string | null;
  source: "generated" | "fallback" | "user_edited";
  penStyle: PenStyle;
  revision: number;
  updatedAt: IsoDateTime;
  saveState: DiarySaveState;
}

export type AppErrorCode =
  | "AUTH_REQUIRED"
  | "VALIDATION_FAILED"
  | "UPLOAD_FAILED"
  | "AI_RECOGNITION_FAILED"
  | "AI_DIARY_FAILED"
  | "AI_REPLY_FAILED"
  | "REVISION_CONFLICT"
  | "RATE_LIMITED"
  | "STORAGE_PERMISSION_DENIED"
  | "SHARE_CANCELLED"
  | "NETWORK_OFFLINE";

export interface FieldError {
  field: string;
  message: string;
}

export interface AppError {
  code: AppErrorCode;
  message: string;
  retryable: boolean;
  requestId: string;
  fieldErrors: readonly FieldError[];
}

export interface ApiErrorEnvelope {
  error: AppError;
}

export interface ProgressMetric {
  label: string;
  value: number;
  unit: string;
}

export interface WeeklyFrequencyBar {
  dayLabel: string;
  heightSourcePx: number;
  active: boolean;
}

export interface FourWeekVolumeBar {
  label: string;
  heightSourcePx: number;
  active: boolean;
}

export interface PenStyleOption {
  id: PenStyle;
  label: string;
  note: string;
}

export interface ProgressVM {
  caption: string;
  captionRight: string;
  title: string;
  seal: string;
  weekCount: number;
  streakDays: number;
  weeklyFrequencyLabel: string;
  weeklyBars: readonly WeeklyFrequencyBar[];
  capacityLabel: string;
  capacityNote: string;
  capacityBars: readonly FourWeekVolumeBar[];
  penStyleLabel: string;
  penStyleNote: string;
  penStyles: readonly PenStyleOption[];
  defaultPenStyle: PenStyle;
  declarations: readonly string[];
  declarationNote: string;
  versionLabel: string;
}
