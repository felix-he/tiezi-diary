/** 账号级铁子聊天、私有媒体和 Markdown 日记的 HTTP 入口。 */
import { Router, type NextFunction, type Response } from "express";
import multer from "multer";
import { authRequired, type AuthedRequest } from "../auth";
import type { JournalModel } from "../journal-model";
import { addJournalPhoto, journalPhoto } from "../journal-media";
import {
  getJournalDraft, JournalError, journalDay, journalOperation, journalTurnInput, listJournalDocuments,
  listJournalMessages, saveJournalDocument, saveJournalDraft,
} from "../journal-service";
import { runJournalTurn } from "../journal-turn";
import { validateJournalSnapshot } from "../markdown-diary";
import { PlanLimitError } from "../plan-service";
import { rateLimit } from "../rate-limit";
import { journalMemoryRouter } from "./journal-memory";
import { exportJournalCard } from "../journal-share";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 0 } });
type Handler = (req: AuthedRequest, res: Response) => unknown;

/** 将外部数据错误映射到业务状态，避免数据库错误泄露内部细节。 */
function routeError(error: unknown, res: Response, next: NextFunction): void {
  if (error instanceof PlanLimitError) { res.status(error.status).json(error.payload); return; }
  if (error instanceof JournalError) { res.status(error.status).json({ message: error.message }); return; }
  if (error instanceof multer.MulterError) {
    res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: "上传的照片无效或超出 8 MB" });
    return;
  }
  next(error);
}

/** 兼容 Express 4 的异步和同步路由异常。 */
function handle(action: Handler) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try { await action(req, res); } catch (error) { routeError(error, res, next); }
  };
}

/** 确认 JSON 负载为键值对象。 */
function journalBody(req: AuthedRequest): Record<string, unknown> {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new JournalError(400, "请求内容无效");
  }
  return req.body;
}

/** 把领域层输入异常标为客户端错误。 */
function validated<T>(parse: () => T): T {
  try { return parse(); }
  catch (error) {
    if (error instanceof TypeError) throw new JournalError(400, error.message);
    throw error;
  }
}

/** 路径文档 ID 必须是安全正整数。 */
function documentId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new JournalError(404, "日记不存在");
  return Number(raw);
}

/** 保存已展示的内容，客户端提交完整快照。 */
function save(req: AuthedRequest, res: Response, id?: number): void {
  const body = journalBody(req);
  const operation = journalOperation(body, req.auth!.uid);
  if (journalDay(body.businessDate) !== operation.threadId) throw new JournalError(400, "日记日期与会话不匹配");
  const snapshot = validated(() => validateJournalSnapshot(body));
  res.status(id === undefined ? 201 : 200).json(saveJournalDocument(operation, snapshot, id));
}

/** 限流通过后执行回合。第一条分块前可沿用普通 HTTP 错误码。 */
async function turn(req: AuthedRequest, res: Response, model?: JournalModel): Promise<void> {
  const body = journalBody(req);
  if ("role" in body) throw new JournalError(400, "消息角色由铁子服务端确定");
  const input = validated(() => journalTurnInput(body, req.auth!.uid));
  const stream = /\bapplication\/x-ndjson\b/.test(req.get("accept") ?? "");
  /** 首个事件确定传输格式，断线后仍可安全提交并重放回执。 */
  const emit = (data: object): void => {
    if (res.destroyed || res.writableEnded) return;
    if (!res.headersSent) {
      res.set("X-Accel-Buffering", "no");
      res.set("Content-Type", "application/x-ndjson; charset=utf-8");
    }
    res.write(JSON.stringify(data) + "\n");
  };
  try {
    const result = await runJournalTurn(
      input,
      model,
      stream ? (text) => emit({ type: "delta", text }) : undefined,
      req.requestId,
    );
    if (stream) { emit({ type: "result", ...result }); res.end(); }
    else if (!res.destroyed) res.json(result);
  } catch (error) {
    if (!res.headersSent) throw error;
    emit({ type: "error", status: error instanceof JournalError ? error.status : 502,
      message: error instanceof JournalError ? error.message : "铁子暂时无法回复" });
    res.end();
  }
}

/** 组装认证后的接口，测试可注入模型。 */
export function createJournalRouter(model?: JournalModel): Router {
  const router = Router();
  router.use(authRequired);
  router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
  router.get("/messages", handle((req, res) => res.json({
    messages: listJournalMessages({ userId: req.auth!.uid, threadId: journalDay(req.query.threadId) }),
  })));
  router.get("/draft", handle((req, res) => res.json({
    draft: getJournalDraft({ userId: req.auth!.uid, threadId: journalDay(req.query.threadId) }),
  })));
  router.put("/draft", handle((req, res) => {
    const body = journalBody(req);
    const operation = journalOperation(body, req.auth!.uid);
    if (body.businessDate !== undefined && journalDay(body.businessDate) !== operation.threadId) {
      throw new JournalError(400, "草稿日期与当前会话不匹配");
    }
    res.json(saveJournalDraft(operation, validated(() => validateJournalSnapshot(body))));
  }));
  router.get("/documents", handle((req, res) => res.json({ documents: listJournalDocuments(req.auth!.uid) })));
  router.get("/documents/:id/share", rateLimit({ scope: "journal-share", limit: 15, windowMs: 60_000 }), handle(async (req, res) => {
    const revision = Number(req.query.revision);
    const layout = req.query.layout ?? "hero";
    if (typeof req.query.revision !== "string" || !/^[1-9]\d*$/.test(req.query.revision) ||
        !Number.isSafeInteger(revision) || (layout !== "hero" && layout !== "strip")) {
      throw new JournalError(400, "分享版本或版式无效");
    }
    const image = await exportJournalCard(req.auth!.uid, documentId(req.params.id), revision, layout);
    res.attachment("tiezi-journal.jpg").set("X-Content-Type-Options", "nosniff").send(image);
  }));
  router.post("/documents", handle((req, res) => save(req, res)));
  router.put("/documents/:id", handle((req, res) => save(req, res, documentId(req.params.id))));
  router.post("/turn", rateLimit({ scope: "journal-turn", limit: 10, windowMs: 60_000 }), handle((req, res) => turn(req, res, model)));
  router.post("/media", rateLimit({ scope: "journal-media", limit: 24, windowMs: 60_000 }), upload.single("file"), handle(async (req, res) => {
    if (!req.file) throw new JournalError(400, "请选择要上传的照片");
    res.status(201).json({ ref: await addJournalPhoto(req.auth!.uid, req.file.buffer) });
  }));
  router.get("/media/:ref", handle((req, res) => {
    res.type("jpeg").set("Content-Disposition", "inline").set("X-Content-Type-Options", "nosniff")
      .send(Buffer.from(journalPhoto(req.auth!.uid, req.params.ref)));
  }));
  router.use(journalMemoryRouter);
  router.use((error: unknown, _req: AuthedRequest, res: Response, next: NextFunction) => routeError(error, res, next));
  return router;
}
