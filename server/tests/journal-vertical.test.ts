/** 使用真实 HTTP、账号库和注入模型验证聊天与 Markdown 日记。 */
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import test from "node:test";
import Jimp from "jimp";
import { config } from "../src/config";
import { closeDb, getDb } from "../src/db";
import { createApp } from "../src/index";
import { journalPhoto } from "../src/journal-media";
import { type JournalModel } from "../src/journal-model";
import { insertJournalMessage } from "../src/journal-service";
import { resetRateLimitBuckets } from "../src/rate-limit";

const threadId = "2026-12-18";

/** 启动同一账号后端，便于在测试中重开库并模拟换设备。 */
async function listen(model: JournalModel) {
  const server = createServer(await createApp(model));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    /** 发送与客户端一致的 JSON 和 multipart 请求。 */
    request(route: string, token?: string, body?: object, method = body ? "POST" : "GET") {
      const headers: Record<string, string> = token ? { Authorization: "Bearer " + token } : {};
      if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
      return fetch("http://127.0.0.1:" + port + route, {
        method, headers, body: body instanceof FormData ? body : body && JSON.stringify(body),
      });
    },
    /** 先结束 HTTP 请求，再关闭 DB 连接。 */
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      closeDb();
    },
  };
}

/** 上传一个小测试图，服务端用与真机相同的解码路径。 */
async function upload(app: Awaited<ReturnType<typeof listen>>, token: string): Promise<string> {
  const buffer = await new Jimp(32, 32, 0x555555ff).getBufferAsync(Jimp.MIME_JPEG);
  const body = new FormData();
  body.append("file", new Blob([new Uint8Array(buffer)], { type: "image/jpeg" }), "photo.jpg");
  const response = await app.request("/api/journal/media", token, body);
  assert.equal(response.status, 201);
  return (await response.json()).ref;
}

test("combines two photos and the latest correction without saving until authorized", async () => {
  let modelCalls = 0;
  const markdown = "# 训练\r\n\r\n- 卧推做了 4 组\r\n- 划船做了 4 组  \r\n";
  /** 注入确定性结果，断言模型获得的上下文与身份均来自持久化数据。 */
  const model: JournalModel = async (context) => {
    modelCalls++;
    const users = context.messages.filter((message) => message.role === "user");
    const latest = users.at(-1)!;
    if (latest.content === "就这样收进训练册吧" || latest.content === "保存日记") return { reply: "已保存。", save: true };
    if (latest.content === "先别保存日记" || latest.content === "这是在讨论保存吗？") return { reply: "知道了" };
    if (latest.content !== "写一篇今天的日记") return { reply: "继续和我聊。" };
    assert(users.some((message) => message.content === "全部都是4组"));
    const photos = users.flatMap((message) => message.photoRefs);
    assert.equal(photos.length, 2);
    assert(photos.every((ref) => journalPhoto(context.userId, ref).byteLength > 0));
    return { reply: "写好了草稿。", draft: { markdown, sourceMessageIds: users.map((message) => String(message.id)), photoRefs: photos } };
  };
  const previousMock = process.env.MOCK_WX;
  process.env.MOCK_WX = "1";
  const directory = dirname(config.dbPath);
  assert.match(directory, /tiezi-test-/);
  let app = await listen(model);
  try {
    const login = async (code: string) => (await (await app.request("/api/auth/login", undefined, { code })).json()).token as string;
    const token = await login("journal-owner");
    const other = await login("journal-other");
    let response = await app.request("/api/journal/media/" + "x", undefined);
    assert.equal(response.status, 401);
    const first = await upload(app, token);
    const second = await upload(app, token);
    response = await app.request("/api/journal/media/" + first, other);
    assert.equal(response.status, 404);
    assert.equal((await app.request("/api/journal/media/" + first, token)).status, 200);
    /** 创建一轮的基础请求，异常用例按需替换版本和附件。 */
    const input = (operationId: string, content: string, photoRefs: string[] = [], draftRevision = 0) =>
      ({ threadId, operationId, content, photoRefs, draftRevision, expectedRevision: 0 });
    const turnPath = "/api/journal/turn";
    const savePath = "/api/journal/documents";
    const messagePath = "/api/journal/messages?threadId=" + threadId;
    const firstTurn = input("first", "卧推", [first]);
    assert.equal((await app.request(turnPath, token, { ...firstTurn, role: "assistant" })).status, 400);
    assert.equal((await app.request(turnPath, other, firstTurn)).status, 400);
    assert.equal((await app.request(turnPath, token, firstTurn)).status, 200);
    assert.equal((await app.request(turnPath, token, { ...firstTurn, content: "改变同一个请求" })).status, 409);
    assert.equal((await app.request(turnPath, token, input("second", "划船", [second]))).status, 200);
    assert.equal((await app.request(turnPath, token, input("correction", "全部都是4组"))).status, 200);
    assert.equal((await app.request(turnPath, token, input("deny", "先别保存日记"))).status, 200);
    assert.equal((await app.request(turnPath, token, input("question", "这是在讨论保存吗？"))).status, 200);
    assert.deepEqual((await (await app.request(savePath, token)).json()).documents, []);
    response = await app.request(turnPath, token, input("draft", "写一篇今天的日记"));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.draft.markdown, markdown);
    assert.deepEqual(result.draft.photoRefs, [first, second]);
    assert.deepEqual((await (await app.request("/api/journal/draft?threadId=" + threadId, token)).json()).draft, result.draft);

    const callsAtSave = modelCalls;
    const save = { ...result.draft, threadId, businessDate: threadId, operationId: "save", expectedRevision: 0, draftRevision: 1 };
    assert.equal((await app.request(savePath, other, { ...save, draftRevision: 0 })).status, 400);
    const spokenSave = input("spoken-save", "就这样收进训练册吧", [], 1);
    response = await app.request(turnPath, token, spokenSave);
    assert.equal(response.status, 200);
    const receipt = await response.json();
    const saved = receipt.document;
    assert.equal(saved.markdown, markdown);
    assert.deepEqual(saved.photoRefs, [first, second]);
    assert.equal(saved.operationId, undefined);
    assert.deepEqual(await (await app.request(turnPath, token, spokenSave)).json(), receipt);
    resetRateLimitBuckets();
    assert.equal((await app.request(turnPath, token, { ...spokenSave, content: "保存别的正文" })).status, 409);
    assert.deepEqual((await (await app.request(savePath, token)).json()).documents, [saved]);
    const documentPath = savePath + "/" + saved.id;
    assert.equal((await app.request(documentPath, token, { ...save, operationId: "stale" }, "PUT")).status, 409);
    assert.equal((await app.request(documentPath + "/versions", other)).status, 404);
    const edited = { ...save, markdown: "我的修改", photoRefs: [], sourceMessageIds: [], operationId: "edit", expectedRevision: 1, draftRevision: 0 };
    assert.equal((await app.request(documentPath, token, edited, "PUT")).status, 200);
    assert.equal(modelCalls, callsAtSave + 1);

    await app.close();
    app = await listen(model);
    resetRateLimitBuckets();
    const anotherDevice = await login("journal-owner");
    const history = (await (await app.request(messagePath, anotherDevice)).json()).messages;
    assert.equal(history.length, 14);
    assert.deepEqual(history[0].photoRefs, [first]);
    assert.equal((await app.request(documentPath + "/versions", anotherDevice)).status, 404);
    const current = (await (await app.request(savePath, anotherDevice)).json()).documents[0];
    assert.equal(current.revision, 2);
    assert.deepEqual(current.photoRefs, []);
    assert.equal(current.markdown, "我的修改");
    assert.equal(getDb().prepare("SELECT COUNT(*) AS n FROM journal_documents WHERE id=?").get(saved.id)?.n, 1);
    assert.deepEqual((await (await app.request(messagePath, other)).json()).messages, []);
    assert.equal((await app.request(turnPath, anotherDevice, {
      ...input("cross-thread", "这是另一日", [first]), threadId: "2026-12-17",
    })).status, 400);
    response = await app.request(turnPath, anotherDevice, {
      ...input("save-existing", "保存日记"), expectedRevision: 2,
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).document.revision, 2);
    assert.equal(modelCalls, callsAtSave + 2);
  } finally {
    await app.close();
    if (previousMock === undefined) delete process.env.MOCK_WX;
    else process.env.MOCK_WX = previousMock;

  }
});

test("forgetting a source blocks drafts and shares while preserving independent written history", async () => {
  process.env.MOCK_WX = "1";
  const privateText = "这段铁子今后不要再用";
  const day = "2026-12-17";
  let observed = "";
  const app = await listen(async (context) => {
    observed = JSON.stringify(context);
    const latest = context.messages.at(-1)!;
    const original = context.messages.find((message) => message.content === privateText);
    if (latest.content === "总结并保存今天的训练") {
      return { reply: "整理好了。", draft: {
        markdown: "# 训练\n" + privateText, sourceMessageIds: [String(original!.id)],
        photoRefs: original!.photoRefs,
      }, save: true };
    }
    return { reply: "陪你聊聊。" };
  });
  try {
    const login = async (code: string) => (await (await app.request("/api/auth/login", undefined, { code })).json()).token as string;
    const token = await login("privacy-owner");
    const other = await login("privacy-other");
    const ref = await upload(app, token);
    /** 创建自然对话请求，版本与线程可由后续场景替换。 */
    const turn = (operationId: string, content: string, threadId = day) =>
      ({ threadId, operationId, content, expectedRevision: 0, draftRevision: 0, photoRefs: [] });
    const first = await (await app.request("/api/journal/turn", token, { ...turn("private", privateText), photoRefs: [ref] })).json();
    const source = first.messages[0].id;
    const memoryInput = { sourceMessageId: source, content: privateText };
    assert.equal((await app.request("/api/journal/memories", other, memoryInput)).status, 404);
    assert.equal((await app.request("/api/journal/memories", token, memoryInput)).status, 200);
    const memories = (await (await app.request("/api/journal/memories", token)).json()).memories;
    assert.equal(memories[0].content, privateText);
    const save = turn("one-turn-save", "总结并保存今天的训练");
    const saved = (await (await app.request("/api/journal/turn", token, save)).json()).document;
    assert.deepEqual(saved.photoRefs, [ref]);
    const docPath = "/api/journal/documents/" + saved.id;
    const share = await app.request(docPath + "/share?revision=1&layout=strip", token);
    assert.equal(share.status, 200);
    assert.match(share.headers.get("content-disposition") || "", /tiezi-journal\.jpg/);
    assert.equal((await app.request(docPath + "/share?revision=1", other)).status, 404);
    await app.request("/api/journal/turn", token, turn("compare", "昨天练了什么", threadId));
    assert.ok(observed.includes(privateText));

    const memoryPath = "/api/journal/memories/" + memories[0].id;
    assert.equal((await app.request(memoryPath, token, { content: "用这个最新记忆" }, "PUT")).status, 200);
    await app.request("/api/journal/turn", token, turn("revised-compare", "昨天练了什么", threadId));
    assert.ok(observed.includes("用这个最新记忆"));
    assert.ok(!observed.includes(privateText));
    assert.equal((await app.request(docPath + "/share?revision=1", token)).status, 409);
    assert.equal((await app.request("/api/journal/turn", token, save)).status, 409);
    const excluded = (await (await app.request("/api/journal/documents", token)).json()).documents[0];
    assert.equal(excluded.markdown, saved.markdown);
    assert.equal(excluded.excluded, true);
    const messagesPath = "/api/journal/messages?threadId=" + day;
    const retained = (await (await app.request(messagesPath, token)).json()).messages;
    assert.equal(retained[0].content, privateText);
    assert.equal(retained[0].hidden, true);

    assert.equal((await app.request(memoryPath, token, undefined, "DELETE")).status, 200);
    assert.equal((await app.request("/api/journal/memories", token, memoryInput)).status, 404);
    await app.request("/api/journal/turn", token, turn("forgotten", "昨天练了什么", threadId));
    assert.ok(!observed.includes("用这个最新记忆"));
    const visibility = "/api/journal/messages/" + source + "/visibility";
    assert.equal((await app.request(visibility, other, { hidden: false }, "PUT")).status, 404);
    assert.equal((await app.request(visibility, token, { hidden: false }, "PUT")).status, 200);
    assert.equal((await app.request(docPath + "/share?revision=1", token)).status, 200);

    const draft = { ...turn("manual-draft", "", day), ...excluded, expectedRevision: 1, draftRevision: 0, markdown: "调整为手写稿" };
    const draftResponse = await app.request("/api/journal/draft", token, draft, "PUT");
    assert.equal(draftResponse.status, 200);
    assert.equal((await app.request("/api/journal/media/" + ref, token, undefined, "DELETE")).status, 200);
    assert.equal((await app.request("/api/journal/draft", token, draft, "PUT")).status, 409);
    assert.equal((await app.request("/api/journal/media/" + ref, token)).status, 404);
    assert.equal((await app.request(docPath + "?expectedRevision=2", token, undefined, "DELETE")).status, 409);
    assert.equal((await app.request(docPath + "?expectedRevision=1", token, undefined, "DELETE")).status, 200);
    assert.equal((await app.request(docPath + "/versions", token)).status, 404);
    assert.equal((await (await app.request(messagesPath, token)).json()).messages[0].content, privateText);
    assert.equal((await app.request("/api/journal/threads/" + day, token, undefined, "DELETE")).status, 200);
    assert.deepEqual((await (await app.request(messagesPath, token)).json()).messages, []);
  } finally {
    await app.close();
    rmSync(dirname(config.dbPath), { recursive: true, force: true });
  }
});

test("a failed current snapshot write rolls back publication and quota and retries the original turn", async () => {
  process.env.MOCK_WX = "1";
  const app = await listen(async ({ messages }) => ({ reply: "整理好了。", save: true, draft: {
    markdown: "# 原样发布\r\n", sourceMessageIds: [String(messages.at(-1)!.id)], photoRefs: [],
  } }));
  try {
    const login = await (await app.request("/api/auth/login", undefined, { code: "atomic-journal" })).json();
    const input = { threadId, operationId: "transaction-failure", content: "总结并保存今天的训练",
      draftRevision: 0, expectedRevision: 0, photoRefs: [] };
    const db = getDb();
    db.exec(`CREATE TRIGGER reject_journal_document BEFORE INSERT ON journal_documents
      BEGIN SELECT RAISE(ABORT, 'injected snapshot fault'); END`);
    const failed = await app.request("/api/journal/turn", login.token, input);
    assert.equal(failed.status, 500);
    assert.deepEqual((await (await app.request("/api/journal/documents", login.token)).json()).documents, []);
    assert.equal(db.prepare("SELECT COALESCE(sum(body_writes),0) AS n FROM plan_usage WHERE user_id=?").get(login.uid)?.n, 0);
    db.exec("DROP TRIGGER reject_journal_document");
    const retry = await app.request("/api/journal/turn", login.token, input);
    assert.equal(retry.status, 200);
    const accepted = await retry.json();
    assert.equal(accepted.document.markdown, "# 原样发布\r\n");
    assert.equal((await (await app.request("/api/journal/messages?threadId=" + threadId, login.token)).json()).messages.length, 2);
    assert.equal(db.prepare("SELECT sum(body_writes) AS n FROM plan_usage WHERE user_id=?").get(login.uid)?.n, 1);
  } finally {
    await app.close();
    rmSync(dirname(config.dbPath), { recursive: true, force: true });
  }
});

test("older same-day user evidence survives a long chat and direct save commits the shown Markdown", async () => {
  process.env.MOCK_WX = "1";
  const markdown = "# 训练记录\n\n第一条的事实  \n";
  let modelCalls = 0;
  const app = await listen(async ({ messages }) => {
    modelCalls++;
    assert.equal(messages[0].content, "保留第一条的事实");
    assert.equal(messages.filter((message) => message.role === "assistant").length, 12);
    return { reply: "整理好了。", draft: { markdown, sourceMessageIds: [String(messages[0].id)], photoRefs: [] } };
  });
  try {
    const { token, uid } = await (await app.request("/api/auth/login", undefined, { code: "long-journal" })).json();
    for (let i = 0; i < 45; ++i) {
      const operation = { userId: uid, threadId, operationId: "history-" + i };
      insertJournalMessage(operation, "user", i === 0 ? "保留第一条的事实" : "一轮普通聊天", []);
      insertJournalMessage(operation, "assistant", "听着。", []);
    }
    const result = await (await app.request("/api/journal/turn", token, {
      threadId, operationId: "long-draft", content: "写今天的日记", draftRevision: 0, expectedRevision: 0, photoRefs: [],
    })).json();
    const answer = { ...result.draft, threadId, businessDate: threadId, operationId: "save", draftRevision: 1, expectedRevision: 0 };
    const path = "/api/journal/documents";
    const response = await app.request(path, token, answer);
    assert.equal(response.status, 201);
    const saved = await response.json();
    assert.equal(saved.markdown, markdown);
    assert.deepEqual(await (await app.request(path, token, answer)).json(), saved);
    assert.equal((await app.request(path, token, { ...answer, markdown: "同操作号换了正文" })).status, 409);
    assert.equal(modelCalls, 1);
  } finally {
    await app.close();
    rmSync(dirname(config.dbPath), { recursive: true, force: true });
  }
});

test("restoring a user message restores only its own assistant reply", async () => {
  process.env.MOCK_WX = "1";
  const app = await listen(async () => ({ reply: "收到。" }));
  try {
    const { token, uid } = await (await app.request("/api/auth/login", undefined, { code: "restore-turn" })).json();
    const first = { userId: uid, threadId, operationId: "restore-first" };
    const firstUser = insertJournalMessage(first, "user", "第一轮原话", []);
    const firstAssistant = insertJournalMessage(first, "assistant", "第一轮回复", []);
    const second = { userId: uid, threadId, operationId: "restore-second" };
    const secondUser = insertJournalMessage(second, "user", "第二轮原话", []);
    const secondAssistant = insertJournalMessage(second, "assistant", "第二轮回复", []);
    const third = { userId: uid, threadId, operationId: "restore-third" };
    const thirdUser = insertJournalMessage(third, "user", "第三轮原话", []);
    const thirdAssistant = insertJournalMessage(third, "assistant", "第三轮回复", []);
    const messagesPath = "/api/journal/messages?threadId=" + threadId;
    const visibility = (id: number, hidden: boolean) => app.request(
      `/api/journal/messages/${id}/visibility`, token, { hidden }, "PUT",
    );
    const read = async () => (await (await app.request(messagesPath, token)).json()).messages as
      Array<{ id: number; hidden?: boolean }>;
    assert.equal((await visibility(firstUser.id, true)).status, 200);
    assert.equal((await visibility(firstUser.id, false)).status, 200);
    const messages = await read();
    assert.equal(messages.find((message) => message.id === firstUser.id)?.hidden, undefined);
    assert.equal(messages.find((message) => message.id === firstAssistant.id)?.hidden, undefined);
    assert.equal(messages.find((message) => message.id === secondUser.id)?.hidden, undefined);
    assert.equal(messages.find((message) => message.id === secondAssistant.id)?.hidden, true);
    assert.equal((await visibility(secondAssistant.id, false)).status, 200);
    assert.equal((await read()).find((message) => message.id === thirdAssistant.id)?.hidden, true);
    assert.equal((await visibility(thirdAssistant.id, false)).status, 200);
    assert.equal((await read()).some((message) => message.hidden), false);
  } finally {
    await app.close();
    rmSync(dirname(config.dbPath), { recursive: true, force: true });
  }
});

test("a direct request to update today's diary writes the new draft in the same turn", async () => {
  process.env.MOCK_WX = "1";
  const app = await listen(async ({ messages }) => {
    const latest = messages.at(-1)!;
    if (latest.content === "总结看看") return {
      reply: "我先整理成草稿。", draft: { markdown: "# 训练\n\n先看看", sourceMessageIds: [String(latest.id)], photoRefs: [] },
    };
    assert.equal(latest.content, "把这次训练更新进今天日记");
    return { reply: "更新好了。", draft: {
      markdown: "# 训练\n\n已更新", sourceMessageIds: [String(latest.id)], photoRefs: [],
    }, save: true };
  });
  try {
    const { token } = await (await app.request("/api/auth/login", undefined, { code: "direct-diary-update" })).json();
    const input = (operationId: string, content: string, draftRevision = 0) => ({
      threadId, operationId, content, expectedRevision: 0, draftRevision, photoRefs: [],
    });
    const preview = await (await app.request("/api/journal/turn", token, input("preview", "总结看看"))).json();
    assert.equal(preview.document, undefined);
    assert.equal(preview.draft.markdown, "# 训练\n\n先看看");
    const update = await (await app.request("/api/journal/turn", token,
      input("direct-update", "把这次训练更新进今天日记", preview.draft.revision))).json();
    assert.equal(update.draft, null);
    assert.equal(update.document.revision, 1);
    assert.equal(update.document.markdown, "# 训练\n\n已更新");
    assert.equal((await (await app.request("/api/journal/documents", token)).json()).documents[0].markdown,
      "# 训练\n\n已更新");
  } finally {
    await app.close();
    rmSync(dirname(config.dbPath), { recursive: true, force: true });
  }
});
