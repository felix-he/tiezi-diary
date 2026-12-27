/** DeepSeek 通过真实 SDK 消费流式回执，所有请求由本地桩截获。 */
import assert from "node:assert/strict";
import test from "node:test";
import { closeDb, ensureDb, getDb } from "../src/db";
import { JournalError } from "../src/journal-service";
import { deepSeekJournalModel, type JournalModelContext } from "../src/journal-model";

const content = "请总结训练并保存";
const baseContext: JournalModelContext = {
  userId: 1, messages: [{ id: 11, threadId: "2026-12-18", operationId: "sdk", role: "user", content,
    photoRefs: [], createdAt: "2026-12-18T09:00:00.000Z" }],
  draft: null, memory: "", history: "", writingStyle: "quiet",
};

/** 用 DeepSeek 的 OpenAI 兼容 SSE 形状返回文本与函数调用。 */
function completion(parts: object[], reason = "stop"): Response {
  const packets = [...parts.map((delta) => ({ delta, finish_reason: null })), { delta: {}, finish_reason: reason }];
  const sse = packets.map((choice) => "data: " + JSON.stringify({
    id: "chat-local", model: "deepseek-flash", created: 1, choices: [{ index: 0, ...choice }],
  }) + "\n\n").join("") + "data: [DONE]\n\n";
  return new Response(sse, { headers: { "Content-Type": "text/event-stream" } });
}

test("accepts structurally valid draft with inferred mood via SDK tool receipts", async (t) => {
  await ensureDb();
  t.after(closeDb);
  const previousKey = process.env.DEEPSEEK_API_KEY;
  const previousBase = process.env.DEEPSEEK_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "stub-only";
  process.env.DEEPSEEK_BASE_URL = "http://localhost.invalid";
  t.after(() => {
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.DEEPSEEK_BASE_URL;
    else process.env.DEEPSEEK_BASE_URL = previousBase;
  });
  const draft = { markdown: "# 我做了训练\r\n练完感觉挺充实的。", title: "充实的一天训练", photoRefs: [], sourceMessageIds: ["11"] };
  const requests: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL | string, options: RequestInit) => {
    assert.equal(String(url), "http://localhost.invalid/chat/completions");
    const payload = JSON.parse(String(options.body));
    requests.push(payload);
    if (requests.length === 2) {
      const toolResults = payload.messages.filter((message: { role: string }) => message.role === "tool")
        .map((result: { content: string }) => JSON.parse(result.content));
      assert.deepEqual(toolResults, [{ drafted: true }, { requested: true }]);
      return completion([{ content: "整理" }, { content: "好了" }]);
    }
    return completion([{ tool_calls: [
      ["draft_diary", { ...draft, evidence: content }],
      ["save_diary", { evidence: content }],
    ].map(([name, args], index) => ({
      index, id: `local-${requests.length}-${index}`, type: "function", function: { name, arguments: JSON.stringify(args) },
    })) }], "tool_calls");
  });
  const tokens: string[] = [];
  const result = await deepSeekJournalModel(baseContext, (text) => tokens.push(text));
  assert.equal(result.reply, "整理好了");
  assert.deepEqual(result.draft, draft);
  assert.equal(result.save, true);
  assert.deepEqual(tokens, ["整理", "好了"]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].thinking.type, "disabled");
  assert.match(JSON.stringify(requests[0].messages), /安静记录/);
  assert.equal(getDb().prepare("SELECT COUNT(*) AS n FROM ai_calls WHERE kind='talk' AND ok=1").get()?.n, 1);
});

test("draft_diary still rejects evidence that does not match the latest user message", async (t) => {
  await ensureDb();
  t.after(closeDb);
  const previousKey = process.env.DEEPSEEK_API_KEY;
  const previousBase = process.env.DEEPSEEK_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "stub-only";
  process.env.DEEPSEEK_BASE_URL = "http://localhost.invalid";
  t.after(() => {
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.DEEPSEEK_BASE_URL;
    else process.env.DEEPSEEK_BASE_URL = previousBase;
  });
  const draft = { markdown: "# 我做了训练\r\n", photoRefs: [], sourceMessageIds: ["11"] };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    if (calls === 1) {
      return completion([{ tool_calls: [{
        index: 0, id: "local-1", type: "function", function: {
          name: "draft_diary",
          arguments: JSON.stringify({ ...draft, evidence: "这不是用户本轮原话" }),
        },
      }] }], "tool_calls");
    }
    return completion([{ content: "好" }]);
  });
  const result = await deepSeekJournalModel(baseContext);
  assert.equal(result.draft, undefined);
  assert.equal(result.reply, "好");
  assert.equal(calls, 2);
});

test("empty_reply keeps failReason on JournalError through model catch", async (t) => {
  await ensureDb();
  t.after(closeDb);
  const previousKey = process.env.DEEPSEEK_API_KEY;
  const previousBase = process.env.DEEPSEEK_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "stub-only";
  process.env.DEEPSEEK_BASE_URL = "http://localhost.invalid";
  t.after(() => {
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.DEEPSEEK_BASE_URL;
    else process.env.DEEPSEEK_BASE_URL = previousBase;
  });
  t.mock.method(globalThis, "fetch", async () => completion([{ content: "   " }]));
  await assert.rejects(
    () => deepSeekJournalModel(baseContext),
    (error: unknown) => {
      assert.ok(error instanceof JournalError);
      assert.equal(error.failReason, "empty_reply");
      return true;
    },
  );
});

test("missing model configuration fails before making a request", async (t) => {
  const previousKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = "";
  t.after(() => {
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
  });
  const request = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected request"); });
  await assert.rejects(deepSeekJournalModel(baseContext), { status: 503 });
  assert.equal(request.mock.calls.length, 0);
});
