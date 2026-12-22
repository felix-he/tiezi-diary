/** 按微信账号和上海日期持久化未完成的聊天输入、编辑与操作。 */
import { isRecord } from "@/services/api";
import { isThreadId, type JournalBody, type JournalWrite } from "@/services/journal";
import type { Turn } from "@/services/journal-turn";

export const TALK_MAX_PHOTOS = 3;

export type TalkScope = { account: string; date: string };
export type TalkPhoto = { localPath: string; ref?: string };
export type TalkEdit = Pick<JournalBody, "markdown" | "title"> & Partial<Pick<JournalBody, "photoRefs" | "sourceMessageIds">> &
  Pick<JournalWrite, "expectedRevision" | "draftRevision">;
export type TalkPending =
  | { kind: "turn"; payload: Turn; photos: TalkPhoto[] }
  | { kind: "draft" | "save"; payload: JournalWrite; documentId?: number };
export type TalkLocal = { input: string; photos: TalkPhoto[]; edit?: TalkEdit; pending?: TalkPending };

const storagePrefix = "tiezi.journal.chat.";

/** 本机仅保存未提交的工作。 */
export function emptyTalkLocal(): TalkLocal {
  return { input: "", photos: [] };
}

/** 一个微信身份的历史恢复不受业务 UID 变动影响。 */
export function talkSessionKey(scope: TalkScope): string {
  return storagePrefix + encodeURIComponent(scope.account) + "." + scope.date;
}

/** 恢复前检查重试参数，避免将损坏的本地记录送到服务端。 */
function validPhotos(value: unknown): value is TalkPhoto[] {
  return Array.isArray(value) && value.length <= TALK_MAX_PHOTOS && value.every((photo) =>
    isRecord(photo) && typeof photo.localPath === "string" && photo.localPath.length > 0 &&
    (photo.ref === undefined || typeof photo.ref === "string" && photo.ref.length > 0));
}

/** 版本 0 表示当前没有对应草稿或正式日记。 */
function validVersions(value: Record<string, unknown>): boolean {
  return [value.expectedRevision, value.draftRevision].every((v) =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
}

/** 已经存在的正文编辑可以继续恢复，附件和来源由底稿补齐。 */
function validEdit(value: unknown): value is TalkEdit {
  return isRecord(value) && typeof value.markdown === "string" && validVersions(value) &&
    (value.title === undefined || typeof value.title === "string" && value.title.length <= 200) &&
    [value.photoRefs, value.sourceMessageIds].every((refs) =>
      refs === undefined || Array.isArray(refs) && refs.every((ref) => typeof ref === "string"));
}

/** 重试使用原始操作号、内容和版本。 */
function validPending(value: unknown, date: string): value is TalkPending {
  if (!isRecord(value) || !isRecord(value.payload)) return false;
  const body = value.payload;
  if (body.threadId !== date || typeof body.operationId !== "string" ||
      !/^[\w-]{1,128}$/.test(body.operationId) || !validVersions(body) ||
      !Array.isArray(body.photoRefs) || !body.photoRefs.every((ref) => typeof ref === "string")) return false;
  if (value.kind === "turn") return typeof body.content === "string" && validPhotos(value.photos);
  return (value.kind === "draft" || value.kind === "save") && body.businessDate === date &&
    typeof body.markdown === "string" && !!body.markdown.trim() &&
    (body.title === undefined || typeof body.title === "string") &&
    Array.isArray(body.sourceMessageIds) && body.sourceMessageIds.every((id) => typeof id === "string") &&
    (value.documentId === undefined || typeof value.documentId === "number" &&
      Number.isSafeInteger(value.documentId) && value.documentId > 0);
}

/** 读取失败保留原存储，由调用者提示重试。 */
export function loadTalkSession(scope: TalkScope): TalkLocal {
  const data: unknown = uni.getStorageSync(talkSessionKey(scope));
  if (data == null || data === "") return emptyTalkLocal();
  if (!isRecord(data) || typeof data.input !== "string" || !validPhotos(data.photos) ||
      (data.edit !== undefined && !validEdit(data.edit)) ||
      (data.pending !== undefined && !validPending(data.pending, scope.date))) throw new Error("本机聊天输入无法读取");
  return data as TalkLocal;
}

/** 只有成功落盘后才允许发起可能重复提交的网络操作。 */
export function saveTalkSession(state: TalkLocal, scope: TalkScope): void {
  const key = talkSessionKey(scope);
  if (state.input || state.photos.length || state.edit || state.pending) uni.setStorageSync(key, state);
  else uni.removeStorageSync(key);
}

/** 在离线恢复时也可以回到留有待处理操作的日期。 */
export function archivedTalkDates(account: string, today: string): string[] {
  const prefix = storagePrefix + encodeURIComponent(account) + ".";
  return uni.getStorageInfoSync().keys
    .filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length))
    .filter((day) => day !== today && isThreadId(day)).sort().reverse();
}
