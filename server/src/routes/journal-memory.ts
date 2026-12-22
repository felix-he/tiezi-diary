/** 在已登录的日记路由下提供原始聊天回看、记忆管理和按对象删除。 */
import { Router } from "express";
import type { AuthedRequest } from "../auth";
import {
  addJournalMemory, changeJournalMemory, journalThreads, listJournalMemories,
  removeJournalChat, removeJournalDocument, removeJournalPhoto, setJournalChatVisibility,
} from "../journal-memory";
import { journalDay, JournalError } from "../journal-service";

export const journalMemoryRouter = Router();

/** 拒绝小数、数组和隐式转换得到的资源标识或版本号。 */
function positiveNumber(value: unknown): number {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) value = Number(value);
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new JournalError(400, "请核对记录编号和版本");
  }
  return value;
}

/** 用户主动确认长期记忆，限制单条长度以控制每轮模型输入。 */
function memoryText(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 500 || value.includes("\0")) {
    throw new JournalError(400, "请将记忆写成 1 至 500 字的内容");
  }
  return value.trim();
}

/** 回看包括没有正式日记的聊天日。 */
journalMemoryRouter.get("/threads", (req: AuthedRequest, res) => {
  res.json({ threads: journalThreads(req.auth!.uid) });
});

/** 从服务端读取跨端一致的记忆列表。 */
journalMemoryRouter.get("/memories", (req: AuthedRequest, res) => {
  res.json({ memories: listJournalMemories(req.auth!.uid) });
});

/** 以登录身份和用户消息创建记忆。 */
journalMemoryRouter.post("/memories", (req: AuthedRequest, res) => {
  addJournalMemory(req.auth!.uid, positiveNumber(req.body?.sourceMessageId), memoryText(req.body?.content));
  res.json({ ok: true });
});

/** 更正记忆只影响模型上下文，保留原话。 */
journalMemoryRouter.put("/memories/:id", (req: AuthedRequest, res) => {
  changeJournalMemory(req.auth!.uid, positiveNumber(req.params.id), memoryText(req.body?.content));
  res.json({ ok: true });
});

/** 忘记用户选中的一条长期记忆。 */
journalMemoryRouter.delete("/memories/:id", (req: AuthedRequest, res) => {
  changeJournalMemory(req.auth!.uid, positiveNumber(req.params.id));
  res.json({ ok: true });
});

/** 删除单条原话或铁子回复。 */
journalMemoryRouter.delete("/messages/:id", (req: AuthedRequest, res) => {
  removeJournalChat(req.auth!.uid, positiveNumber(req.params.id));
  res.json({ ok: true });
});

/** 用户选择原话是否可供后续分析、写作或分享。 */
journalMemoryRouter.put("/messages/:id/visibility", (req: AuthedRequest, res) => {
  if (typeof req.body?.hidden !== "boolean") throw new JournalError(400, "请选择隐去或解除");
  setJournalChatVisibility(req.auth!.uid, positiveNumber(req.params.id), req.body.hidden);
  res.json({ ok: true });
});

/** 按明确给出的业务日期删除整段聊天。 */
journalMemoryRouter.delete("/threads/:threadId", (req: AuthedRequest, res) => {
  removeJournalChat(req.auth!.uid, journalDay(req.params.threadId));
  res.json({ ok: true });
});

/** 从当前账号删除照片及所有附件关联。 */
journalMemoryRouter.delete("/media/:ref", (req: AuthedRequest, res) => {
  removeJournalPhoto(req.auth!.uid, req.params.ref);
  res.json({ ok: true });
});

/** 以用户看到的正式版本为准执行日记删除。 */
journalMemoryRouter.delete("/documents/:id", (req: AuthedRequest, res) => {
  removeJournalDocument(req.auth!.uid, positiveNumber(req.params.id), positiveNumber(req.query.expectedRevision));
  res.json({ ok: true });
});
