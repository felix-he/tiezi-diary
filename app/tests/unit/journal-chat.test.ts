/** 覆盖聊天重放、跨端冲突、本机编辑和账号隔离。 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resetUniStorage } from "../setup";
import { shanghaiDate } from "@/domain/date";
import { ApiError } from "@/services/api";
import type { JournalChatMessage, JournalDocument, JournalDraft, JournalWrite } from "@/services/journal";
import { journalStream, type Turn } from "@/services/journal-turn";
import { Utf8ChunkDecoder } from "@/services/utf8-chunk";
import { useTalkSession } from "@/pages/diary/talk-session";
import { emptyTalkLocal, loadTalkSession, saveTalkSession } from "@/pages/diary/talk-storage";
import { talkSourceExcluded } from "@/pages/diary/talk-state";

const state = vi.hoisted(() => ({
  account: "a", token: "token-a", messages: [] as JournalChatMessage[],
  draft: null as JournalDraft | null, document: undefined as JournalDocument | undefined,
  send: vi.fn(), save: vi.fn(), edit: vi.fn(), upload: vi.fn(),
}));
vi.mock("@/data/store", () => ({ currentAccount: () => state.account }));
vi.mock("@/services/auth", () => ({ ensureSession: vi.fn(), wechatLogin: vi.fn() }));
vi.mock("@/services/api", async (original) => ({
  ...await original<typeof import("@/services/api")>(),
  getToken: () => state.token,
}));
vi.mock("@/services/journal", async (original) => ({
  ...await original<typeof import("@/services/journal")>(),
  getJournalDocuments: async () => state.document ? [state.document] : [],
  getJournalMessages: async () => state.messages,
  getJournalDraft: async () => state.draft,
  putJournalDraft: state.edit,
  saveJournalDocument: state.save,
  uploadJournalPhoto: state.upload,
}));
vi.mock("@/services/journal-turn", async (original) => ({
  ...await original<typeof import("@/services/journal-turn")>(),
  postJournalTurn: state.send,
}));

const date = shanghaiDate();
const source = { title: "今天的训练", sourceMessageIds: [], photoRefs: [] };

/** 生成与请求关联的服务端持久消息。 */
function messages(input: Turn): JournalChatMessage[] {
  const identifiers = { threadId: input.threadId, operationId: input.operationId, createdAt: "2026-12-17T18:00:00Z" };
  return [
    { ...identifiers, id: 1, role: "user", content: input.content, photoRefs: input.photoRefs },
    { ...identifiers, id: 2, role: "assistant", content: "听见了🏋️", photoRefs: [] },
  ];
}

/** 将原始请求的消息作为这个回合实际提交的终态。 */
function acceptTurn(input: Turn) {
  state.messages = messages(input);
  return { messages: state.messages, draft: state.draft };
}

beforeEach(() => {
  resetUniStorage();
  vi.clearAllMocks();
  state.account = "a";
  state.token = "token-a";
  state.messages = [];
  state.draft = null;
  state.document = undefined;
  state.send.mockImplementation(async (input: Turn) => acceptTurn(input));
  state.edit.mockImplementation(async (input: JournalWrite) => {
    state.draft = { ...source, markdown: input.markdown, revision: input.draftRevision + 1, baseRevision: input.expectedRevision };
    return state.draft;
  });
  state.save.mockImplementation(async (input: JournalWrite) => {
    state.draft = null;
    state.document = {
      ...source, ...input, id: 10, userId: 1, revision: input.expectedRevision + 1,
      createdAt: "2026-12-17T18:00:00Z", updatedAt: "2026-12-17T18:00:00Z",
    };
    return state.document;
  });
});

describe("账号和日期的聊天回执", () => {
  it("自动发布回执立即成为当前会话稿件并可直接打开训练册", async () => {
    const document: JournalDocument = {
      ...source, markdown: "# 更新后的日记\n\n保留训练原文。", id: 10, userId: 1,
      threadId: date, businessDate: date, revision: 1,
      createdAt: "2026-12-17T18:00:00Z", updatedAt: "2026-12-17T18:00:00Z",
    };
    state.send.mockImplementationOnce(async (input: Turn) => {
      acceptTurn(input);
      state.document = document;
      return { messages: state.messages, draft: null, document };
    });
    const view = useTalkSession(vi.fn());
    await view.open(date);
    view.setInput("更新我的日记，保留已经写好的内容");
    await view.send();
    expect(view.remote.value.document).toEqual(document);
    expect(view.remote.value.draft).toBeNull();
    expect(view.working.value).toBe(document.markdown);
    expect(view.editable.value).toBe(true);
  });

  it("断网重开后以同一操作号重试同一原话", async () => {
    state.send.mockRejectedValueOnce(new ApiError(0, "离线", "network"));
    const first = useTalkSession(vi.fn());
    await first.open(date);
    first.setInput("全部都是四组");
    await first.send();
    const original = state.send.mock.calls[0][0];
    first.close();

    const restored = useTalkSession(vi.fn());
    await restored.open(date);
    expect(restored.local.value.pending?.payload).toEqual(original);
    expect(await restored.retry()).toBe(true);
    expect(state.send.mock.calls[1][0]).toEqual(original);
    expect(restored.local.value.pending).toBeUndefined();
    expect(restored.remote.value.messages).toHaveLength(2);
  });

  it("流式回执丢失后，重开时从原始聊天识别已完成操作", async () => {
    state.send.mockImplementationOnce(async (input: Turn) => {
      acceptTurn(input);
      throw new ApiError(0, "终态丢失");
    });
    const first = useTalkSession(vi.fn());
    await first.open(date);
    first.setInput("今天跑了三公里");
    await first.send();
    expect(first.local.value.pending).toBeDefined();

    const restored = useTalkSession(vi.fn());
    await restored.open(date);
    expect(restored.local.value.pending).toBeUndefined();
    expect(restored.remote.value.messages.map((item) => item.content)).toEqual(["今天跑了三公里", "听见了🏋️"]);
    expect(state.send).toHaveBeenCalledTimes(1);
  });

  it("三张照片中途失败时只重传剩余照片", async () => {
    state.upload.mockResolvedValueOnce({ ref: "photo-1" }).mockResolvedValueOnce({ ref: "photo-2" })
      .mockRejectedValueOnce(new ApiError(0, "离线")).mockResolvedValueOnce({ ref: "photo-3" });
    saveTalkSession({ ...emptyTalkLocal(), photos: ["one", "two", "three"].map((localPath) => ({ localPath })) }, { account: "a", date });
    const first = useTalkSession(vi.fn());
    await first.open(date);
    await first.send();
    expect(state.send).not.toHaveBeenCalled();
    expect(first.local.value.pending?.payload.photoRefs).toEqual(["photo-1", "photo-2"]);

    const restored = useTalkSession(vi.fn());
    await restored.open(date);
    await restored.retry();
    expect(state.upload.mock.calls.map(([path]) => path)).toEqual(["one", "two", "three", "three"]);
    expect(state.send.mock.calls[0][0].photoRefs).toEqual(["photo-1", "photo-2", "photo-3"]);
  });

  it("换号后遏止迟到回复，不将旧账号待发操作写入新账号", async () => {
    let finish!: (result: ReturnType<typeof acceptTurn>) => void;
    state.send.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const view = useTalkSession(vi.fn());
    await view.open(date);
    view.setInput("账号 A 的原话");
    const pending = view.send();

    state.account = "b";
    state.token = "token-b";
    await view.open(date);
    finish({ messages: messages(state.send.mock.calls[0][0]), draft: null });
    await pending;

    expect(view.remote.value.messages).toHaveLength(0);
    expect(loadTalkSession({ account: "a", date }).pending).toBeDefined();
    expect(loadTalkSession({ account: "b", date })).toEqual(emptyTalkLocal());
  });
});

describe("日记 Markdown 的手写和正式保存", () => {
  it("已自动发布的日记不显示重复保存操作，编辑稿仍可显式保存", () => {
    const page = readFileSync(new URL("../../src/pages/diary/talk.vue", import.meta.url), "utf8");
    const saveControl = page.match(/<view v-if="([^"]+)" class="link save-link" data-qa="talk-save-diary"/)?.[1];
    expect(saveControl).toBe("editable && !conflict && working.trim() && (local.edit || remote.draft)");
    expect(saveControl).toContain("remote.draft");
    expect(page).toContain("@click=\"saveEditedDiary\"");
  });

  it("先同步本机原样编辑，再发出请铁子调整的聊天", async () => {
    state.draft = { ...source, markdown: "初稿", revision: 1, baseRevision: 0 };
    const view = useTalkSession(vi.fn());
    await view.open(date);
    view.setMarkdown(" # 改过了\n\n下一段  \n");
    view.setInput("保留标题，调整下一段");
    await view.send();
    expect(state.edit.mock.calls[0][0].markdown).toBe(" # 改过了\n\n下一段  \n");
    expect(state.send.mock.calls[0][0]).toMatchObject({ draftRevision: 2, expectedRevision: 0 });
  });

  it("云端稿件有改动时保留本机正文，用户选定后保存当前显示版本", async () => {
    state.draft = { ...source, markdown: "初稿", revision: 1, baseRevision: 0 };
    const saved = vi.fn();
    const view = useTalkSession(saved);
    await view.open(date);
    view.setMarkdown("本机正文\n\n");
    state.draft = { ...source, markdown: "另一端的正文", revision: 2, baseRevision: 0 };
    await view.refresh();
    expect(view.conflict.value).toBe(true);
    expect(view.working.value).toBe("本机正文\n\n");
    expect(await view.write("save")).toBe(false);
    expect(state.save).not.toHaveBeenCalled();

    view.resolveEdit(true);
    expect(await view.write("save")).toBe(true);
    expect(state.save.mock.calls[0][0]).toMatchObject({ draftRevision: 2, markdown: "本机正文\n\n" });
    expect(state.send).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledOnce();
  });

  it("未手改的预览保存遇到冲突时，保留用户刚确认的预览供比对", async () => {
    state.draft = { ...source, markdown: "原来看到的草稿", revision: 1, baseRevision: 0 };
    const view = useTalkSession(vi.fn());
    await view.open(date);
    state.draft = { ...source, markdown: "云端新稿", revision: 2, baseRevision: 0 };
    state.save.mockRejectedValueOnce(new ApiError(409, "日记或草稿已更新"));

    expect(await view.write("save")).toBe(false);
    expect(view.local.value.pending).toBeUndefined();
    expect(view.conflict.value).toBe(true);
    expect(view.working.value).toBe("原来看到的草稿");
    expect(view.latest.value?.markdown).toBe("云端新稿");
  });
  it("已存日记可改标题和正文并移除日记配图，保留来源关联", async () => {
    state.document = {
      ...source, markdown: "训练原文", title: "原题", photoRefs: ["journal-photo"], sourceMessageIds: ["1"],
      id: 10, userId: 1, threadId: date, businessDate: date, revision: 1,
      createdAt: "2026-12-17T18:00:00Z", updatedAt: "2026-12-17T18:00:00Z",
    };
    const view = useTalkSession(vi.fn());
    await view.open(date);
    view.setTitle("新标题");
    view.setMarkdown("手写正文");
    view.removeDiaryPhoto("journal-photo");
    expect(view.local.value.edit).toMatchObject({
      title: "新标题", markdown: "手写正文", photoRefs: [], sourceMessageIds: ["1"],
    });
    expect(await view.write("draft")).toBe(true);
    expect(state.edit.mock.calls[0][0]).toMatchObject({
      title: "新标题", markdown: "手写正文", photoRefs: [], sourceMessageIds: ["1"], expectedRevision: 1,
    });
  });

  it("引用已隐去的聊天时禁止再次编辑日记来源", () => {
    const remote = {
      messages: [{ id: 4, threadId: date, operationId: "op", role: "user", content: "隐去", photoRefs: [], createdAt: "", hidden: true }] as JournalChatMessage[],
      draft: null,
      document: {
        ...source, markdown: "原文", sourceMessageIds: ["4"], id: 10, userId: 1, threadId: date, revision: 1,
        createdAt: "", updatedAt: "",
      },
    };
    expect(talkSourceExcluded(remote)).toBe(true);
    const view = useTalkSession(vi.fn());
    expect(view.editable.value).toBe(false);
  });
});

describe("聊天流终态", () => {
  it("跨字节和行分片保留中文与 emoji，只有原操作的终态才确认", () => {
    const turn = { threadId: date, operationId: "test-turn", content: "你好", photoRefs: [], expectedRevision: 0, draftRevision: 0 };
    const onDelta = vi.fn();
    const stream = journalStream(turn, onDelta);
    const decoder = new Utf8ChunkDecoder(false);
    const bytes = new TextEncoder().encode(
      JSON.stringify({ type: "delta", text: "听见了🏋️" }) + "\n" + JSON.stringify(acceptTurn(turn)),
    );
    for (const byte of bytes) stream.push(decoder.pushBytes(Uint8Array.of(byte)));
    stream.push(decoder.finish());
    expect(onDelta).toHaveBeenCalledWith("听见了🏋️");
    expect(stream.finish(200).messages).toHaveLength(2);

    const wrong = journalStream({ ...turn, operationId: "other-turn" }, vi.fn());
    wrong.push(JSON.stringify(acceptTurn(turn)));
    expect(() => wrong.finish(200)).toThrow("回复未收全");
  });
});
