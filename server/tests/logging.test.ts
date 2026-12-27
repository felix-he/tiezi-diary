/** 运行日志只保留元数据，并覆盖滚动、双写、保留、写失败、解析失败和对话失败。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { config } from "../src/config";
import { closeDb } from "../src/db";
import { createApp } from "../src/index";
import {
  configureLoggerForTests, emitLogDestinationErrorForTests, flushLogs, initLogger, logEvent, pruneLogsByAge,
  pruneLogsBySizeCap, retentionCutoffYmd, sanitizeError,
} from "../src/logger";
import type { JournalModel } from "../src/journal-model";
import { JournalError } from "../src/journal-service";
import request from "./request";

const secretTalk = "今晚卧推只做了三组秘密原文";
const secretDiary = "# 秘密日记正文不得进日志";
const secretPhoto = "PHOTO_BYTES_SHOULD_NOT_APPEAR";
const secretToken = "Bearer secret-token-value";
const secretOpenid = "openid-should-not-be-logged";

/** 读出当前隔离日志目录中的全部文本。 */
async function readLogText(glob?: (name: string) => boolean): Promise<string> {
  await initLogger();
  flushLogs();
  await new Promise((resolve) => setTimeout(resolve, 50));
  flushLogs();
  if (!fs.existsSync(config.logDir)) return "";
  const pick = glob ?? (() => true);
  return fs.readdirSync(config.logDir)
    .filter((name) => name.endsWith(".log") && pick(name))
    .map((name) => fs.readFileSync(path.join(config.logDir, name), "utf8"))
    .join("\n");
}

function readAppLogText(): Promise<string> {
  return readLogText((name) => name.startsWith("app."));
}

function readErrorLogText(): Promise<string> {
  return readLogText((name) => name.startsWith("error."));
}

/** 列出当前隔离目录中的应用日志文件。 */
function listAppLogs(): string[] {
  if (!fs.existsSync(config.logDir)) return [];
  return fs.readdirSync(config.logDir).filter((name) => name.startsWith("app.") && name.endsWith(".log"));
}

test("logs redact conversation, diary, photo, token and openid", async (t) => {
  t.after(async () => {
    await configureLoggerForTests();
    closeDb();
  });
  process.env.MOCK_WX = "1";
  const app = await createApp(async () => ({ reply: "收到。" }));
  const login = await request(app).post("/api/auth/login").send({ code: secretOpenid });
  assert.equal(login.status, 200);
  const token = login.body.token as string;
  const turn = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-18", operationId: "log-redact", content: secretTalk,
    photoRefs: [], expectedRevision: 0, draftRevision: 0,
  });
  assert.equal(turn.status, 200);
  logEvent("info", "redact_probe", {
    content: secretTalk, markdown: secretDiary, title: secretDiary, body: secretTalk,
    headers: { authorization: secretToken }, authorization: secretToken, token: secretToken,
    openid: secretOpenid, photo: secretPhoto, jpeg: secretPhoto,
  });
  const sdkError = Object.assign(new Error(`model failed ${secretTalk} ${secretDiary}`), {
    name: "AI_APICallError",
    code: "UND_ERR",
    status: 502,
    requestBodyValues: { prompt: secretTalk, authorization: secretToken },
  });
  logEvent("error", "sdk_probe", { error: sdkError, cause: sanitizeError(sdkError) });
  const text = await readAppLogText();
  for (const secret of [secretTalk, secretDiary, secretPhoto, secretToken, "secret-token-value", secretOpenid, login.body.openid]) {
    assert.equal(text.includes(String(secret)), false, `log leaked ${secret}`);
  }
  assert.match(text, /"event":"http_request"/);
  assert.match(text, /"errType":"AI_APICallError"/);
});

test("invalid JSON returns 400 without echoing the body and always sets X-Request-Id", async (t) => {
  t.after(() => closeDb());
  const app = await createApp();
  const health = await request(app).get("/health?from=secret-query");
  assert.equal(health.status, 200);
  assert.equal(typeof health.headers["x-request-id"], "string");
  const raw = `{"content":"${secretTalk}"`;
  const server = await new Promise<{ port: number; close: () => Promise<void> }>((resolve) => {
    const listener = http.createServer(app);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        port,
        close: () => new Promise((done) => listener.close(() => done())),
      });
    });
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/journal/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: secretToken },
      body: raw,
    });
    const body = await response.json() as { error?: string; message?: string };
    assert.equal(response.status, 400);
    assert.equal(body.error, "bad_request");
    assert.equal(typeof response.headers.get("x-request-id"), "string");
    assert.equal(JSON.stringify(body).includes(secretTalk), false);
    const text = await readAppLogText();
    assert.equal(text.includes(secretTalk), false);
    assert.equal(text.includes(raw), false);
    assert.match(text, /"event":"json_parse_fail"/);
    assert.match(text, /"path":"\/health"/);
    assert.equal(text.includes("secret-query"), false);
  } finally {
    await server.close();
  }
});

test("rotation still rolls by size while retention prunes by age", async (t) => {
  t.after(async () => {
    await configureLoggerForTests();
  });
  fs.mkdirSync(config.logDir, { recursive: true });
  const cutoff = retentionCutoffYmd(7);
  const oldDate = "1999-01-01";
  assert.ok(oldDate < cutoff);
  fs.writeFileSync(path.join(config.logDir, `app.${oldDate}.log`), "old\n");
  await configureLoggerForTests({ size: "1k", retainDays: 7 });
  for (let i = 0; i < 40; i += 1) logEvent("info", "rotate_probe", { n: i, pad: "x".repeat(200) });
  flushLogs();
  await new Promise((resolve) => setTimeout(resolve, 150));
  let files = listAppLogs();
  for (let i = 0; i < 20 && !files.some((name) => /\.\d+\.log$/.test(name)); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    flushLogs();
    files = listAppLogs();
  }
  assert.ok(files.length >= 1);
  assert.ok(files.some((name) => name.includes("app.")), `expected rotated app logs, got ${files.join(",")}`);
  assert.equal(files.some((name) => name.includes(oldDate)), false);
  const text = await readAppLogText();
  assert.match(text, /rotate_probe/);
});

test("warn and error dual-write to error log but stay in app log", async (t) => {
  t.after(async () => {
    await configureLoggerForTests();
    closeDb();
  });
  await configureLoggerForTests();
  logEvent("info", "dual_info_probe", { n: 1 });
  logEvent("warn", "dual_warn_probe", { n: 2 });
  logEvent("error", "dual_error_probe", { n: 3 });
  const appText = await readAppLogText();
  const errText = await readErrorLogText();
  assert.match(appText, /dual_info_probe/);
  assert.match(appText, /dual_warn_probe/);
  assert.match(appText, /dual_error_probe/);
  assert.equal(errText.includes("dual_info_probe"), false);
  assert.match(errText, /dual_warn_probe/);
  assert.match(errText, /dual_error_probe/);
});

test("pruneLogsByAge removes app and error files older than retain window", async (t) => {
  t.after(async () => {
    await configureLoggerForTests();
  });
  fs.mkdirSync(config.logDir, { recursive: true });
  const cutoff = retentionCutoffYmd(7);
  const keepDay = cutoff;
  const dropDay = "1990-06-01";
  fs.writeFileSync(path.join(config.logDir, `app.${dropDay}.log`), "drop\n");
  fs.writeFileSync(path.join(config.logDir, `error.${dropDay}.log`), "drop\n");
  fs.writeFileSync(path.join(config.logDir, `app.${keepDay}.log`), "keep\n");
  pruneLogsByAge(config.logDir, 7);
  const names = fs.readdirSync(config.logDir);
  assert.equal(names.includes(`app.${dropDay}.log`), false);
  assert.equal(names.includes(`error.${dropDay}.log`), false);
  assert.equal(names.includes(`app.${keepDay}.log`), true);
});

test("pruneLogsBySizeCap deletes oldest files until under cap", async (t) => {
  t.after(async () => {
    await configureLoggerForTests();
  });
  fs.mkdirSync(config.logDir, { recursive: true });
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  const stamp = `${y}-${m}-${d}`;
  fs.writeFileSync(path.join(config.logDir, `app.${stamp}.1.log`), "a".repeat(600));
  fs.writeFileSync(path.join(config.logDir, `app.${stamp}.2.log`), "b".repeat(600));
  fs.writeFileSync(path.join(config.logDir, `error.${stamp}.1.log`), "c".repeat(600));
  pruneLogsBySizeCap(config.logDir, 1500);
  const total = fs.readdirSync(config.logDir)
    .filter((name) => name.endsWith(".log"))
    .reduce((sum, name) => sum + fs.statSync(path.join(config.logDir, name)).size, 0);
  assert.ok(total <= 1500);
});

test("log write failure goes to stderr and does not fail the request", async (t) => {
  const lines: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  t.after(async () => {
    process.stderr.write = original;
    await configureLoggerForTests();
    closeDb();
  });
  await configureLoggerForTests({ failWrites: true });
  const app = await createApp();
  const health = await request(app).get("/health");
  assert.equal(health.status, 200);
  assert.equal(typeof health.headers["x-request-id"], "string");
  flushLogs();
  const stderr = lines.join("");
  assert.ok(stderr.includes("[logger] write failed"));
  assert.ok(stderr.includes("http_request"));
});

test("async destination error replays recent log lines to stderr", async (t) => {
  const lines: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  t.after(async () => {
    process.stderr.write = original;
    await configureLoggerForTests();
    closeDb();
  });
  await configureLoggerForTests();
  const app = await createApp();
  const health = await request(app).get("/health");
  assert.equal(health.status, 200);
  flushLogs();
  emitLogDestinationErrorForTests(new Error("async disk failed"));
  logEvent("info", "after_dest_error", { n: 1 });
  const stderr = lines.join("");
  assert.ok(stderr.includes("[logger] write failed"));
  assert.ok(stderr.includes("http_request"));
  assert.ok(stderr.includes("after_dest_error"));
  const again = await request(app).get("/health");
  assert.equal(again.status, 200);
});

test("unchanged draft chat turn does not log journal_draft_update", async (t) => {
  t.after(() => closeDb());
  process.env.MOCK_WX = "1";
  const markdown = "# 已有草稿不得因闲聊被记成更新";
  const model: JournalModel = async (context) => {
    const latest = context.messages.at(-1)!;
    if (latest.content === "先写草稿") {
      return { reply: "写好了。", draft: { markdown, sourceMessageIds: [String(latest.id)], photoRefs: [] } };
    }
    return { reply: "继续聊。" };
  };
  const app = await createApp(model);
  const login = await request(app).post("/api/auth/login").send({ code: "log-draft-keep" });
  const token = login.body.token as string;
  const first = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-20", operationId: "draft-keep-1", content: "先写草稿",
    photoRefs: [], expectedRevision: 0, draftRevision: 0,
  });
  assert.equal(first.status, 200);
  const revision = first.body.draft.revision as number;
  const second = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-20", operationId: "draft-keep-2", content: secretTalk,
    photoRefs: [], expectedRevision: 0, draftRevision: revision,
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.draft.revision, revision);
  const text = await readAppLogText();
  assert.equal(text.includes(secretTalk), false);
  assert.equal(text.includes(markdown), false);
  const updates = text.split("\n").map((line) => {
    try { return JSON.parse(line) as Record<string, unknown>; } catch { return null; }
  }).filter((row) => row?.event === "journal_draft_update" && row.revision === revision);
  assert.equal(updates.length, 0);
});

test("unchanged model draft does not claim draft was updated in the assistant reply", async (t) => {
  t.after(() => closeDb());
  process.env.MOCK_WX = "1";
  const markdown = "# 稳定草稿";
  let sourceId = "";
  const model: JournalModel = async (context) => {
    const latest = context.messages.at(-1)!;
    if (latest.content === "先写草稿") {
      sourceId = String(latest.id);
      return { reply: "写好了。", draft: { markdown, sourceMessageIds: [sourceId], photoRefs: [] } };
    }
    if (latest.content === "加上心情") {
      return { reply: "日记草稿已更新。", draft: { markdown, sourceMessageIds: [sourceId], photoRefs: [] } };
    }
    return { reply: "好。" };
  };
  const app = await createApp(model);
  const login = await request(app).post("/api/auth/login").send({ code: "log-draft-reply" });
  const token = login.body.token as string;
  const first = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-21", operationId: "draft-reply-1", content: "先写草稿",
    photoRefs: [], expectedRevision: 0, draftRevision: 0,
  });
  assert.equal(first.status, 200);
  const revision = first.body.draft.revision as number;
  const second = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-21", operationId: "draft-reply-2", content: "加上心情",
    photoRefs: [], expectedRevision: 0, draftRevision: revision,
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.draft.revision, revision);
  const assistant = second.body.messages.find((message: { role: string }) => message.role === "assistant");
  assert.equal(assistant?.content, "这轮没有整理出新的日记内容。");
  const text = await readAppLogText();
  const updates = text.split("\n").map((line) => {
    try { return JSON.parse(line) as Record<string, unknown>; } catch { return null; }
  }).filter((row) => row?.event === "journal_draft_update" && row.threadId === "2026-12-21");
  assert.equal(updates.length, 0);
});

test("startup prunes log files older than retain days", async (t) => {
  t.after(async () => {
    await configureLoggerForTests();
  });
  await configureLoggerForTests({ retainDays: 7 });
  fs.mkdirSync(config.logDir, { recursive: true });
  for (const name of fs.readdirSync(config.logDir).filter((n) => n.endsWith(".log"))) {
    fs.unlinkSync(path.join(config.logDir, name));
  }
  fs.writeFileSync(path.join(config.logDir, "app.1999-12-31.log"), "old\n");
  fs.writeFileSync(path.join(config.logDir, "error.1999-12-31.log"), "old\n");
  await configureLoggerForTests({ retainDays: 7 });
  const names = fs.readdirSync(config.logDir);
  assert.equal(names.includes("app.1999-12-31.log"), false);
  assert.equal(names.includes("error.1999-12-31.log"), false);
});

test("ndjson client disconnect still logs disconnect and http access without conversation text", async (t) => {
  t.after(() => closeDb());
  process.env.MOCK_WX = "1";
  const model: JournalModel = async (_context, delta) => {
    delta?.("先出一块");
    await new Promise((resolve) => setTimeout(resolve, 250));
    return { reply: secretTalk };
  };
  const app = await createApp(model);
  const login = await request(app).post("/api/auth/login").send({ code: "log-disconnect" });
  const token = login.body.token as string;
  const server = await new Promise<{ port: number; close: () => Promise<void> }>((resolve) => {
    const listener = http.createServer(app);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        port,
        close: () => new Promise((done) => listener.close(() => done())),
      });
    });
  });
  try {
    const requestId = await new Promise<string>((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1", port: server.port, path: "/api/journal/turn", method: "POST",
        headers: {
          Authorization: "Bearer " + token, Accept: "application/x-ndjson", "Content-Type": "application/json",
        },
      }, (res) => {
        const id = String(res.headers["x-request-id"] || "");
        res.once("data", () => {
          req.destroy();
          resolve(id);
        });
      });
      req.on("error", () => undefined);
      req.end(JSON.stringify({
        threadId: "2026-12-21", operationId: "disconnect-1", content: secretTalk,
        photoRefs: [], expectedRevision: 0, draftRevision: 0,
      }));
      setTimeout(() => reject(new Error("ndjson turn produced no chunk")), 3000);
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const text = await readAppLogText();
    assert.equal(text.includes(secretTalk), false);
    const rows = text.split("\n").map((line) => {
      try { return JSON.parse(line) as Record<string, unknown>; } catch { return null; }
    });
    const disconnect = rows.find((row) => row?.event === "http_client_disconnect" && row.requestId === requestId);
    const access = rows.filter((row) => row?.event === "http_request" && row.requestId === requestId);
    assert.ok(disconnect, "expected http_client_disconnect");
    assert.equal(access.length, 1);
    assert.equal(disconnect?.path, "/api/journal/turn");
    assert.equal(typeof disconnect?.durationMs, "number");
  } finally {
    await server.close();
  }
});

test("conversation failure logs duration, model, failStage and failReason without conversation text", async (t) => {
  t.after(() => closeDb());
  process.env.MOCK_WX = "1";
  const model: JournalModel = async (_context, delta) => {
    delta?.("半句");
    throw Object.assign(new Error(`upstream ${secretTalk}`), {
      name: "AI_APICallError", status: 502, usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18 },
      hadReply: true, hadDraft: false, hadSave: false, failReason: "stream",
    });
  };
  const app = await createApp(model);
  const login = await request(app).post("/api/auth/login").send({ code: "log-fail-user" });
  const token = login.body.token as string;
  const turn = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-19", operationId: "log-fail", content: secretTalk,
    photoRefs: [], expectedRevision: 0, draftRevision: 0,
  });
  assert.equal(turn.status, 502);
  const requestId = String(turn.headers["x-request-id"] || "");
  const text = await readAppLogText();
  assert.equal(text.includes(secretTalk), false);
  const rows = text.split("\n").map((line) => {
    try { return JSON.parse(line) as Record<string, unknown>; } catch { return null; }
  });
  const fail = rows.find((row) => row?.event === "journal_turn_fail");
  const access = rows.find((row) => row?.event === "http_request" && row.requestId === requestId);
  assert.ok(fail);
  assert.ok(access);
  assert.equal(fail?.requestId, requestId);
  assert.equal(fail?.failStage, "stream");
  assert.equal(fail?.failReason, "stream");
  assert.equal(fail?.hadReply, true);
  assert.equal(typeof fail?.durationMs, "number");
  assert.equal(fail?.model, config.deepseekModel);
  assert.equal((fail?.error as { errType?: string } | undefined)?.errType, "AI_APICallError");
  assert.deepEqual(fail?.usage, { inputTokens: 11, outputTokens: 7, totalTokens: 18 });
});

test("persist-stage journal_turn_fail logs hadReply hadDraft hadSave from model output", async (t) => {
  t.after(() => closeDb());
  process.env.MOCK_WX = "1";
  const model: JournalModel = async (context) => {
    const latest = context.messages.at(-1)!;
    return {
      reply: "模型已回复",
      draft: { markdown: "", sourceMessageIds: [String(latest.id)], photoRefs: [] },
      save: true,
    };
  };
  const app = await createApp(model);
  const login = await request(app).post("/api/auth/login").send({ code: "persist-outcome-flags" });
  const token = login.body.token as string;
  const turn = await request(app).post("/api/journal/turn").auth(token).send({
    threadId: "2026-12-25", operationId: "persist-flags", content: "总结训练",
    photoRefs: [], expectedRevision: 0, draftRevision: 0,
  });
  assert.equal(turn.status, 502);
  const text = await readAppLogText();
  const fail = text.split("\n").map((line) => {
    try { return JSON.parse(line) as Record<string, unknown>; } catch { return null; }
  }).find((row) => row?.event === "journal_turn_fail" && row.failStage === "persist");
  assert.ok(fail);
  assert.equal(fail?.hadReply, true);
  assert.equal(fail?.hadDraft, true);
  assert.equal(fail?.hadSave, true);
  assert.equal(fail?.failReason, "draft_invalid");
});

test("journal turn failure reasons for empty reply and provider", async (t) => {
  t.after(() => closeDb());
  process.env.MOCK_WX = "1";
  const cases: Array<{ model: JournalModel; op: string; day: string; failReason: string; hadReply?: boolean }> = [
    {
      model: async () => {
        throw new JournalError(502, "铁子这次没有生成回复，请重试", {
          failReason: "empty_reply", hadReply: false, hadDraft: false, hadSave: false,
        });
      },
      op: "empty-reply", day: "2026-12-22", failReason: "empty_reply", hadReply: false,
    },
    {
      model: async () => {
        throw Object.assign(new Error("provider down"), {
          name: "AI_APICallError", failReason: "provider", hadReply: false, hadDraft: false, hadSave: false,
        });
      },
      op: "provider-fail", day: "2026-12-24", failReason: "provider", hadReply: false,
    },
  ];
  const loginApp = await createApp(async () => ({ reply: "x" }));
  const login = await request(loginApp).post("/api/auth/login").send({ code: "fail-reason-user" });
  const token = login.body.token as string;
  for (const item of cases) {
    const app = await createApp(item.model);
    const turn = await request(app).post("/api/journal/turn").auth(token).send({
      threadId: item.day, operationId: item.op, content: "占位", photoRefs: [],
      expectedRevision: 0, draftRevision: 0,
    });
    assert.equal(turn.status, 502);
    const text = await readAppLogText();
    const fail = text.split("\n").map((line) => {
      try { return JSON.parse(line) as Record<string, unknown>; } catch { return null; }
    }).find((row) => row?.event === "journal_turn_fail" && row.threadId === item.day);
    assert.ok(fail, `missing journal_turn_fail for ${item.op}`);
    assert.equal(fail?.failReason, item.failReason);
    if (item.hadReply !== undefined) assert.equal(fail?.hadReply, item.hadReply);
  }
});