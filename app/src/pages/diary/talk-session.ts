/** 按账号和上海日期管理聊天回合、在途回执与手写日记。 */
import { computed, ref } from "vue";
import { currentAccount } from "@/data/store";
import { shanghaiDate } from "@/domain/date";
import { ApiError, getToken } from "@/services/api";
import { ensureSession, wechatLogin } from "@/services/auth";
import {
  getJournalDocuments, getJournalDraft, getJournalMessages, putJournalDraft,
  saveJournalDocument, uploadJournalPhoto, type JournalDocument,
} from "@/services/journal";
import { postJournalTurn } from "@/services/journal-turn";
import { chooseTalkPhotos } from "./talk-photos";
import { completedTalkTurn, rebaseTalkEdit, talkEditConflict, talkSourceExcluded, talkVersions, talkWrite, TALK_MAX_PHOTOS, type TalkRemote } from "./talk-state";
import { emptyTalkLocal, loadTalkSession, saveTalkSession, talkSessionKey, type TalkLocal, type TalkPending, type TalkScope } from "./talk-storage";

/** 账号或日期切换后清除目前显示的云端聊天。 */
const blankRemote = (): TalkRemote => ({ messages: [], draft: null });

/** 同一操作重试沿用首次写到本机的操作号。 */
function operationId(): string {
  return "journal-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

/** 加载服务器已有的消息、草稿和正式版本。 */
async function readRemote(date: string): Promise<TalkRemote> {
  const [messages, draft, documents] = await Promise.all([
    getJournalMessages(date), getJournalDraft(date), getJournalDocuments(),
  ]);
  return { messages, draft, document: documents.find((document) => document.threadId === date) };
}

/** 页面离开或切换账号后，迟到的响应只留在服务端供恢复。 */
export function useTalkSession(onSaved: (document: JournalDocument, account: string, token: string) => void) {
  const scope = ref<TalkScope>();
  const local = ref(emptyTalkLocal());
  const remote = ref(blankRemote());
  const ready = ref(false);
  const busy = ref(false);
  const loading = ref(false);
  const selecting = ref(false);
  const editing = ref(false);
  const reply = ref("");
  const issue = ref("");
  const storageBlocked = ref(false);
  const authNeeded = ref(false);
  let generation = 0;
  const unsaved = new Map<string, TalkLocal>();

  const latest = computed(() => remote.value.draft ?? remote.value.document);
  const conflict = computed(() => ready.value && talkEditConflict(local.value.edit, remote.value));
  const locked = computed(() => loading.value || busy.value || selecting.value || Boolean(local.value.pending));
  const editable = computed(() => !locked.value && Boolean(latest.value || local.value.edit) && !talkSourceExcluded(remote.value, local.value.edit));
  const working = computed(() => local.value.edit?.markdown ?? latest.value?.markdown ?? "");

  /** 将异步操作限定在页面打开时的账号、日期和令牌。 */
  function guard(token = getToken()): () => boolean {
    const started = generation;
    const account = scope.value?.account;
    return () => started === generation && account === currentAccount() && token === getToken();
  }

  /** 落盘失败时保留页面内输入，阻止联网写入直到成功。 */
  function persist(next: TalkLocal): boolean {
    if (!scope.value?.account || scope.value.account !== currentAccount() || storageBlocked.value) return false;
    local.value = next;
    const key = talkSessionKey(scope.value);
    try {
      saveTalkSession(next, scope.value);
      unsaved.delete(key);
      return true;
    } catch {
      unsaved.set(key, next);
      issue.value = "本机暂时无法保存输入，请重试";
      return false;
    }
  }

  /** 回执失败用服务端提示，离线时保留原始操作。 */
  function showIssue(error: unknown): void {
    authNeeded.value = !getToken() || error instanceof ApiError && error.status === 401;
    issue.value = error instanceof ApiError && error.status !== 0 ? error.message
      : error instanceof ApiError ? "连接中断，输入仍保留" : "铁子暂时没接上，请重试";
  }

  /** 接受远端版本，同时保留本机编辑和仍未完成的操作。 */
  async function refresh(active = guard()): Promise<boolean> {
    if (!scope.value || !active()) return false;
    if (!getToken()) {
      authNeeded.value = true;
      issue.value = "登录后继续和铁子聊天";
      return false;
    }
    loading.value = true;
    issue.value = "";
    try {
      const next = await readRemote(scope.value.date);
      if (!active()) return false;
      remote.value = next;
      ready.value = true;
      authNeeded.value = false;
      if (completedTalkTurn(local.value.pending, next.messages)) persist({ ...local.value, pending: undefined });
      return true;
    } catch (error) {
      if (active()) showIssue(error);
      return false;
    } finally {
      if (active()) loading.value = false;
    }
  }

  /** 切换时立刻撤下上一账号或日期的内容，再读取本机待发操作。 */
  function activateScope(date: string): void {
    const account = currentAccount();
    if (scope.value?.date === date && scope.value.account === account && !storageBlocked.value) return;
    scope.value = { date, account };
    remote.value = blankRemote();
    local.value = emptyTalkLocal();
    ready.value = false;
    storageBlocked.value = false;
    editing.value = false;
    if (!account) return;
    try {
      local.value = unsaved.get(talkSessionKey(scope.value)) ?? loadTalkSession(scope.value);
    } catch {
      storageBlocked.value = true;
    }
  }

  /** 进入某天时恢复待发内容，登录切换身份后重新限定存储范围。 */
  async function open(date: string): Promise<void> {
    const started = ++generation;
    activateScope(date);
    reply.value = "";
    selecting.value = busy.value = loading.value = false;
    if (!getToken()) {
      await ensureSession();
      if (started !== generation) return;
      activateScope(date);
    }
    await refresh();
    if (started !== generation) return;
    if (storageBlocked.value) issue.value = "本机聊天输入读取失败，请重试";
    else if (scope.value && unsaved.has(talkSessionKey(scope.value))) persist(local.value);
  }

  /** 重新登录可以恢复凭据失效和首次离线后的会话。 */
  async function reconnect(): Promise<void> {
    const date = scope.value?.date;
    if (!date || busy.value || selecting.value || loading.value) return;
    const started = generation;
    if (authNeeded.value) await wechatLogin();
    if (started === generation) await open(date);
  }

  /** 输入逐次写入当前账号当天的本机草稿。 */
  function setInput(input: string): void {
    persist({ ...local.value, input });
  }

  /** 新选择补足两张的上限，保留原选择及上传回执。 */
  async function pickPhotos(limit: number): Promise<void> {
    const count = Math.min(TALK_MAX_PHOTOS, limit) - local.value.photos.length;
    if (locked.value || count < 1 || storageBlocked.value) return;
    const active = guard();
    selecting.value = true;
    try {
      const photos = await chooseTalkPhotos(count, active);
      if (active() && photos.length) persist({ ...local.value, photos: [...local.value.photos, ...photos] });
    } finally {
      if (active()) selecting.value = false;
    }
  }

  /** 从待发送输入中移除一张照片。 */
  function dropStaged(index: number): void {
    if (!locked.value) persist({ ...local.value, photos: local.value.photos.filter((_, i) => i !== index) });
  }

  /** 记录编辑基准，覆盖云端稿件前可以检测到另一端改动。 */
  function setMarkdown(markdown: string): void {
    if (!editable.value) return;
    const versions = local.value.edit ?? talkVersions(remote.value);
    const body = talkWriteBody();
    if (body) persist({ ...local.value, edit: { ...versions, ...body, markdown } });
  }

  /** 手动更改日记标题时沿用当前的正文与附件。 */
  function setTitle(title: string): void {
    if (!editable.value || title.length > 200) return;
    const versions = local.value.edit ?? talkVersions(remote.value);
    const body = talkWriteBody();
    if (body) persist({ ...local.value, edit: { ...versions, ...body, title } });
  }

  /** 编辑模式只保存 Markdown 字段和媒体引用，不读取聊天原图文件。 */
  function talkWriteBody() {
    const source = remote.value.draft ?? remote.value.document;
    return source ? {
      markdown: local.value.edit?.markdown ?? source.markdown,
      title: local.value.edit?.title ?? source.title,
      photoRefs: local.value.edit?.photoRefs ?? source.photoRefs,
      sourceMessageIds: local.value.edit?.sourceMessageIds ?? source.sourceMessageIds,
    } : undefined;
  }

  /** 只从日记附件移除照片，聊天消息中的照片引用仍保留。 */
  function removeDiaryPhoto(photoRef: string): void {
    if (!editable.value || !talkWriteBody()?.photoRefs.includes(photoRef)) return;
    const versions = local.value.edit ?? talkVersions(remote.value);
    const body = talkWriteBody();
    if (body) persist({ ...local.value, edit: { ...versions, ...body, photoRefs: body.photoRefs.filter((ref) => ref !== photoRef) } });
  }

  /** 用户比对两版后，可保留本机正文并沿用新版附件，或重新载入新版。 */
  function resolveEdit(useLocal: boolean): void {
    if (!conflict.value || !local.value.edit || locked.value) return;
    const edit = useLocal ? rebaseTalkEdit(local.value.edit, remote.value) : undefined;
    persist({ ...local.value, edit });
  }

  /** 插入终态消息，同时保留完整服务端顺序。 */
  function applyReply(messages: TalkRemote["messages"]): void {
    const merged = new Map(remote.value.messages.map((item) => [item.id, item]));
    for (const message of messages) merged.set(message.id, message);
    remote.value.messages = [...merged.values()].sort((a, b) => a.id - b.id);
  }

  /** 照片逐张落盘上传回执，恢复时只上传尚未完成的照片。 */
  async function runTurn(initial: Extract<TalkPending, { kind: "turn" }>, active: () => boolean): Promise<JournalDocument | undefined> {
    let pending = initial;
    for (const [index, photo] of initial.photos.entries()) {
      if (photo.ref) continue;
      const { ref } = await uploadJournalPhoto(photo.localPath);
      if (!active()) return;
      const photos = pending.photos.map((item, i) => i === index ? { ...item, ref } : item);
      pending = { ...pending, photos, payload: { ...pending.payload, photoRefs: photos.flatMap((item) => item.ref ? [item.ref] : []) } };
      if (!persist({ ...local.value, pending })) throw new Error(issue.value);
    }
    const result = await postJournalTurn(pending.payload, (part) => { if (active()) reply.value += part; });
    if (!active()) return;
    applyReply(result.messages);
    remote.value = { ...remote.value, draft: result.draft, document: result.document ?? remote.value.document };
    return result.document;
  }

  /** 使用同一操作号重试并重新读取当前版本，防止旧回执覆盖跨端新版本。 */
  async function retry(): Promise<boolean> {
    const pending = local.value.pending;
    const where = scope.value;
    if (!pending || !where || busy.value || loading.value || !getToken() || !persist(local.value)) return false;
    const token = getToken();
    const active = guard(token);
    busy.value = true;
    issue.value = reply.value = "";
    try {
      let document: JournalDocument | undefined;
      if (pending.kind === "turn") document = await runTurn(pending, active);
      else if (pending.kind === "draft") {
        const draft = await putJournalDraft(pending.payload);
        if (active()) remote.value.draft = draft;
      } else {
        document = await saveJournalDocument(pending.payload, pending.documentId);
        if (active()) remote.value = { ...remote.value, draft: null, document };
      }
      if (!active()) return false;
      if (document) onSaved(document, where.account, token);
      if (pending.kind !== "turn") editing.value = false;
      persist({ ...local.value, pending: undefined, ...(pending.kind === "turn" ? {} : { edit: undefined }) });
      return await refresh(active) && active();
    } catch (error) {
      if (active()) {
        if (error instanceof ApiError && error.status === 409 && await refresh(active) &&
            active() && pending.kind !== "turn") {
          restoreWrite(pending);
        } else if (active() && local.value.pending) showIssue(error);
      }
      return pending.kind === "turn" && active() && !local.value.pending;
    } finally {
      if (active()) {
        busy.value = false;
        reply.value = "";
      }
    }
  }

  /** 保存失败时保留用户看到的正文及版本，供两版比对。 */
  function restoreWrite(pending: Exclude<TalkPending, { kind: "turn" }>): void {
    const { markdown, draftRevision, expectedRevision } = pending.payload;
    persist({ ...local.value, pending: undefined, edit: local.value.edit ?? { markdown, draftRevision, expectedRevision } });
  }

  /** 用户放弃等待前先回读，避免把已入库原话重新排到发送框。 */
  async function recoverPending(): Promise<void> {
    if (busy.value || loading.value || !local.value.pending) return;
    const active = guard();
    if (!await refresh(active) || !active()) return;
    const pending = local.value.pending;
    if (!pending) return;
    if (pending.kind !== "turn") {
      restoreWrite(pending);
      return;
    }
    const accepted = remote.value.messages.some((message) => message.operationId === pending.payload.operationId);
    const restore = !accepted ? { input: pending.payload.content, photos: pending.photos } : {};
    if (persist({ ...local.value, ...restore, pending: undefined })) issue.value = "";
  }

  /** 创建不可变的写入快照，由服务端进行版本校验。 */
  async function write(kind: "draft" | "save"): Promise<boolean> {
    if (!scope.value || locked.value || conflict.value || !ready.value || !getToken()) return false;
    const payload = talkWrite(scope.value.date, operationId(), remote.value, local.value.edit);
    if (!payload) {
      issue.value = "请先填写日记正文";
      return false;
    }
    const pending = { kind, payload, documentId: remote.value.document?.id };
    return persist({ ...local.value, pending }) && await retry();
  }

  /** 发言前同步手写稿，让铁子在用户刚编辑的版本上继续。 */
  async function send(): Promise<void> {
    if (!scope.value || scope.value.date !== shanghaiDate() || locked.value || conflict.value ||
        (!local.value.input.trim() && !local.value.photos.length) || !ready.value || !getToken()) return;
    const active = guard();
    if (local.value.edit && !await write("draft")) return;
    if (!active() || local.value.pending || !scope.value) return;
    const photos = local.value.photos;
    const payload = {
      threadId: scope.value.date, operationId: operationId(), ...talkVersions(remote.value),
      content: local.value.input, photoRefs: photos.flatMap((item) => item.ref ? [item.ref] : []),
    };
    if (persist({ ...local.value, input: "", photos: [], pending: { kind: "turn", payload, photos } })) await retry();
  }

  /** 离开时失效正在进行的页面更新，已落盘操作可在下次继续。 */
  function close(): void {
    generation++;
  }

  return {
    scope, local, remote, ready, loading, busy, locked, editing, editable, latest, conflict, working, reply, issue, authNeeded,
    open, close, reconnect, refresh, guard, setInput, setMarkdown, setTitle, removeDiaryPhoto, pickPhotos, dropStaged, resolveEdit, retry, recoverPending, write, send,
  };
}
