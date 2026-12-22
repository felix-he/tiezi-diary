/** 聊天、Markdown 日记、记忆和私有照片的 HTTP 契约。 */
import { apiRequest, apiUrl, getToken, isRecord, ApiError } from "./api";

export type JournalChatMessage = {
  id: number;
  threadId: string;
  operationId: string;
  role: "user" | "assistant";
  hidden?: true;
  content: string;
  photoRefs: string[];
  createdAt: string;
};

export type JournalDocument = {
  id: number;
  userId: number;
  threadId: string;
  businessDate?: string;
  markdown: string;
  title?: string;
  sourceMessageIds: string[];
  photoRefs: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
  excluded?: true;
};

export type JournalDraft = {
  markdown: string;
  title?: string;
  photoRefs: string[];
  sourceMessageIds: string[];
  revision: number;
  baseRevision: number;
};

export type JournalTurnResult = {
  messages: JournalChatMessage[];
  draft: JournalDraft | null;
  document?: JournalDocument;
};

/** 来源与媒体引用必须为非空、互异的字符串。 */
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim()) && new Set(value).size === value.length;
}

/** 数据库标识与已存在的版本从 1 起算。 */
function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** 不接受无效日历日期，防止跨日期加载。 */
export function isThreadId(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value + "T00:00:00Z");
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** 校验进入会话的原始消息。 */
export function isJournalChatMessage(value: unknown): value is JournalChatMessage {
  return isRecord(value) && positive(value.id) && isThreadId(value.threadId) &&
    typeof value.operationId === "string" && (value.role === "user" || value.role === "assistant") &&
    (value.hidden === undefined || value.hidden === true) && typeof value.content === "string" && strings(value.photoRefs) && typeof value.createdAt === "string";
}

/** 校验正式日记版本。 */
export function isJournalDocument(value: unknown): value is JournalDocument {
  return isRecord(value) && positive(value.id) && positive(value.userId) &&
    (value.excluded === undefined || value.excluded === true) &&
    isThreadId(value.threadId) && (value.businessDate === undefined || typeof value.businessDate === "string") &&
    typeof value.markdown === "string" && Boolean(value.markdown.trim()) && (value.title === undefined || typeof value.title === "string") &&
    strings(value.sourceMessageIds) && strings(value.photoRefs) && positive(value.revision) &&
    typeof value.createdAt === "string" && typeof value.updatedAt === "string";
}

/** 只接收含基础版本的可恢复草稿。 */
export function isJournalDraft(value: unknown): value is JournalDraft {
  return isRecord(value) && typeof value.markdown === "string" && Boolean(value.markdown.trim()) &&
    (value.title === undefined || typeof value.title === "string") && strings(value.photoRefs) &&
    strings(value.sourceMessageIds) && positive(value.revision) && (value.baseRevision === 0 || positive(value.baseRevision));
}

/** 终态必须带有消息和明确的草稿状态。 */
export function isJournalTurnResult(value: unknown): value is JournalTurnResult {
  return isRecord(value) && Array.isArray(value.messages) && value.messages.every(isJournalChatMessage) &&
    (value.draft === null || isJournalDraft(value.draft)) &&
    (value.document === undefined || isJournalDocument(value.document));
}

/** 读取上海业务日对应的聊天。 */
export function getJournalMessages(threadId: string): Promise<JournalChatMessage[]> {
  return apiRequest({
    path: `/api/journal/messages?threadId=${encodeURIComponent(threadId)}`,
    validate: (value): value is { messages: JournalChatMessage[] } =>
      isRecord(value) && Array.isArray(value.messages) && value.messages.every((item) => isJournalChatMessage(item) && item.threadId === threadId),
  }).then((value) => value.messages);
}

/** 正式记录是所有阅读页面的数据源。 */
export function getJournalDocuments(): Promise<JournalDocument[]> {
  return apiRequest({
    path: "/api/journal/documents",
    validate: (value): value is { documents: JournalDocument[] } =>
      isRecord(value) && Array.isArray(value.documents) && value.documents.every(isJournalDocument),
  }).then((value) => value.documents);
}

/** 当前业务日无待发布内容时返回 null。 */
export function getJournalDraft(threadId: string): Promise<JournalDraft | null> {
  return apiRequest({
    path: `/api/journal/draft?threadId=${encodeURIComponent(threadId)}`,
    validate: (value): value is { draft: JournalDraft | null } =>
      isRecord(value) && (value.draft === null || isJournalDraft(value.draft)),
  }).then((value) => value.draft);
}

export type JournalBody = Pick<JournalDocument, "markdown" | "title" | "photoRefs" | "sourceMessageIds">;
export type JournalWrite = JournalBody & {
  threadId: string;
  businessDate: string;
  operationId: string;
  draftRevision: number;
  expectedRevision: number;
};

/** 手动修改后仅同步草稿，后续对话会看到这一版。 */
export async function putJournalDraft(input: JournalWrite): Promise<JournalDraft> {
  const { draft } = await apiRequest({
    path: "/api/journal/draft", method: "PUT", data: input,
    validate: (value): value is { draft: JournalDraft } => isRecord(value) && isJournalDraft(value.draft),
  });
  return draft;
}

/** 提交所见版本，不调用生成接口。 */
export function saveJournalDocument(payload: JournalWrite, documentId?: number): Promise<JournalDocument> {
  return apiRequest({
    path: documentId ? `/api/journal/documents/${documentId}` : "/api/journal/documents",
    method: documentId ? "PUT" : "POST",
    data: payload,
    timeout: 30000,
    validate: isJournalDocument,
  });
}

/** 上传后仅持久化私有媒体 ID。 */
export function uploadJournalPhoto(filePath: string): Promise<{ ref: string }> {
  return new Promise((resolve, reject) => {
    const token = getToken();
    uni.uploadFile({
      url: apiUrl("/api/journal/media"),
      filePath,
      name: "file",
      header: token ? { Authorization: `Bearer ${token}` } : {},
      timeout: 60000,
      success: (response) => {
        let body: unknown = response.data;
        if (typeof body === "string") {
          try { body = JSON.parse(body) as unknown; } catch { body = null; }
        }
        if (response.statusCode >= 200 && response.statusCode < 300 && isRecord(body) &&
            typeof body.ref === "string" && body.ref.trim()) {
          resolve({ ref: body.ref });
          return;
        }
        reject(new ApiError(response.statusCode || 0, "照片上传失败", "media_upload", body));
      },
      fail: (error) => reject(new ApiError(0,
        isRecord(error) && typeof error.errMsg === "string" ? error.errMsg : "照片上传失败", "network")),
    });
  });
}

/** 原生图片组件只接收本机临时地址，URL 不携带登录凭据。 */
export function downloadJournalFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    uni.downloadFile({
      url: apiUrl(`/api/journal/${path}`),
      timeout: 60000,
      header: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
      success: (result) => result.statusCode >= 200 && result.statusCode < 300 && result.tempFilePath
        ? resolve(result.tempFilePath)
        : reject(new ApiError(result.statusCode || 0, "照片读取失败", "media_read")),
      fail: (error) => reject(new ApiError(0,
        isRecord(error) && typeof error.errMsg === "string" ? error.errMsg : "照片读取失败", "network")),
    });
  });
}

/** 未生成日记的日期也可从聊天历史进入。 */
export async function getJournalThreads(): Promise<string[]> {
  const { threads } = await apiRequest({
    path: "/api/journal/threads",
    validate: (value): value is { threads: string[] } =>
      isRecord(value) && strings(value.threads) && value.threads.every(isThreadId),
  });
  return threads;
}

export type JournalMemory = { id: number; content: string; sourceMessageId: number; updatedAt: string };

/** 长期记忆可由用户查看和纠正。 */
export async function getJournalMemories(): Promise<JournalMemory[]> {
  const { memories } = await apiRequest({
    path: "/api/journal/memories",
    validate: (value): value is { memories: JournalMemory[] } =>
      isRecord(value) && Array.isArray(value.memories) && value.memories.every((m) =>
        isRecord(m) && positive(m.id) && positive(m.sourceMessageId) &&
        typeof m.content === "string" && typeof m.updatedAt === "string"),
  });
  return memories;
}

/** 保存记忆或按用户选择删除单个资源，必须有服务端回执。 */
export function changeJournal(path: string, method: "POST" | "PUT" | "DELETE", data?: Record<string, unknown>) {
  return apiRequest({
    path: "/api/journal/" + path, method, data,
    validate: (value): value is { ok: true } => isRecord(value) && value.ok === true,
  });
}
