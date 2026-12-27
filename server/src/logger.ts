/**
 * 进程内 JSON 日志：按日或 20MB 滚动，最多保留 30 个文件。
 * 只写元数据；写盘失败改走 stderr，不打断请求。
 */
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import pino, { type DestinationStream, type Logger } from "pino";
import { config } from "./config";

/** HTTP 超过该毫秒数记为慢请求。 */
export const SLOW_HTTP_MS = 1000;
/** 铁子整轮超过该毫秒数记为慢回合。 */
export const SLOW_TURN_MS = 8000;
/** 分享出图或照片处理超过该毫秒数记为慢操作。 */
export const SLOW_MEDIA_MS = 3000;
/** 单个日志文件大小上限。 */
export const LOG_ROLL_SIZE = "20m";
/** 日志文件保留上限，含重启前已有文件。 */
export const LOG_FILE_LIMIT = 30;

const DENY_KEYS = new Set([
  "content", "markdown", "title", "body", "headers", "authorization", "token", "secret",
  "phone", "openid", "photo", "jpeg", "bytes", "password", "cookie", "session_key",
  "access_token", "wxsecret", "apikey", "authorizationheader",
]);

export type SanitizedError = {
  errType: string;
  errCode?: string | number;
  status?: number;
  stack?: string[];
};

type LogFields = Record<string, unknown>;
type RollStream = DestinationStream & {
  flushSync?: () => void;
  end?: () => void;
  emit?: (event: string, error?: unknown) => boolean;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
};
type RollFactory = (options: {
  file: string;
  size?: string | number;
  frequency?: string | number;
  mkdir?: boolean;
  dateFormat?: string;
  limit?: { count?: number; removeOtherLogFiles?: boolean };
}) => Promise<RollStream>;

let logger: Logger | null = null;
let rollStream: RollStream | null = null;
let initPromise: Promise<void> | null = null;
let rollSize: string | number = LOG_ROLL_SIZE;
let fileLimit = LOG_FILE_LIMIT;
let failWrites = false;
let destFailed = false;
let pruneRetry = 0;
const pending: Array<() => void> = [];
const recentChunks: string[] = [];
const RECENT_CHUNK_LIMIT = 32;

/** 写盘失败时落到 stderr，自身再失败也吞掉。 */
function writeStderr(line: string): void {
  try {
    process.stderr.write(line.endsWith("\n") ? line : `${line}\n`);
  } catch {
    /* 日志失败不得影响服务 */
  }
}

/** 记录一次日志写入失败。 */
function reportWriteFailure(error: unknown): void {
  const sanitized = sanitizeError(error);
  writeStderr(`[logger] write failed ${JSON.stringify(sanitized)}`);
}

/** 记住最近写入的日志行，供异步落盘失败时回放到 stderr。 */
function rememberChunk(chunk: string): void {
  recentChunks.push(chunk);
  if (recentChunks.length > RECENT_CHUNK_LIMIT) recentChunks.shift();
}

/** 目标流失败后改走 stderr，并把尚未确认落盘的原文补出去。 */
function fallbackDestination(error: unknown): void {
  reportWriteFailure(error);
  if (destFailed) return;
  destFailed = true;
  for (const chunk of recentChunks) writeStderr(chunk);
}

/** 只保留错误类型、代码、状态和栈位置，丢掉可能含原文的 message。 */
export function sanitizeError(error: unknown): SanitizedError {
  if (!error || typeof error !== "object") {
    return { errType: typeof error };
  }
  const value = error as { name?: string; code?: string | number; status?: number; stack?: string };
  const stack = typeof value.stack === "string"
    ? value.stack.split("\n").slice(1).map((line) => line.trim()).filter((line) => line.startsWith("at "))
    : undefined;
  return {
    errType: value.name || error.constructor?.name || "Error",
    ...(value.code !== undefined ? { errCode: value.code } : {}),
    ...(typeof value.status === "number" ? { status: value.status } : {}),
    ...(stack?.length ? { stack } : {}),
  };
}

/** 去掉禁止字段、二进制和原始 Error，避免会话或密钥进日志。 */
export function sanitizeFields(input: unknown, depth = 0): unknown {
  if (input == null || typeof input === "number" || typeof input === "boolean") return input;
  if (typeof input === "string") return input;
  if (typeof input !== "object") return undefined;
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) return undefined;
  if (input instanceof Error) return sanitizeError(input);
  if (depth > 4) return undefined;
  if (Array.isArray(input)) return input.map((item) => sanitizeFields(item, depth + 1)).filter((item) => item !== undefined);
  const out: LogFields = {};
  for (const [key, value] of Object.entries(input as LogFields)) {
    if (DENY_KEYS.has(key.toLowerCase())) continue;
    const next = sanitizeFields(value, depth + 1);
    if (next !== undefined) out[key] = next;
  }
  return out;
}

/** 超过阈值时带上 slow 标记。 */
export function durationFields(durationMs: number, threshold: number): { durationMs: number; slow?: true } {
  return durationMs > threshold ? { durationMs, slow: true } : { durationMs };
}

/** 列出当前日志目录中的应用日志文件。 */
function listLogFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.startsWith("app.") && name.endsWith(".log"))
    .map((name) => path.join(dir, name));
}

/** 启动时把重启前留下的文件也计入保留上限。删不掉时不打断服务，稍后再裁一次。 */
function pruneLogFiles(dir: string, keep: number): void {
  const files = listLogFiles(dir)
    .map((file) => ({ file, mtime: fs.statSync(file).mtimeMs }))
    .sort((a, b) => a.mtime - b.mtime);
  while (files.length > keep) {
    const oldest = files.shift();
    if (!oldest) break;
    try { fs.unlinkSync(oldest.file); } catch { /* 占用中则留给后续重试 */ }
  }
  if (listLogFiles(dir).length > keep && pruneRetry < 10) {
    pruneRetry += 1;
    schedulePrune(dir, keep);
    return;
  }
  pruneRetry = 0;
}

/** 文件仍被占用或新文件尚未出现时延后重试裁剪。 */
function schedulePrune(dir: string, keep: number): void {
  setTimeout(() => {
    try { pruneLogFiles(dir, keep); } catch (error) { reportWriteFailure(error); }
  }, 200).unref();
}

/** 等到滚动目标真正落出新文件后再裁剪，避免新文件晚到变成第 31 个。 */
async function pruneAfterCurrentFile(dir: string, keep: number, before: number): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    const count = listLogFiles(dir).length;
    if (count > before || count > keep) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  pruneLogFiles(dir, keep);
}

/** 创建滚动目标；失败时退回 stderr。 */
async function openDestination(): Promise<DestinationStream> {
  const dir = config.logDir;
  fs.mkdirSync(dir, { recursive: true });
  pruneLogFiles(dir, fileLimit);
  const before = listLogFiles(dir).length;
  const buildRoll = require("pino-roll") as RollFactory;
  const stream = await buildRoll({
    file: path.join(dir, "app"),
    frequency: "daily",
    dateFormat: "yyyy-MM-dd",
    size: rollSize,
    mkdir: true,
    limit: { count: fileLimit, removeOtherLogFiles: true },
  });
  await pruneAfterCurrentFile(dir, fileLimit, before);
  stream.on("error", (error: unknown) => fallbackDestination(error));
  stream.on("cleanup-complete", () => pruneLogFiles(dir, fileLimit));
  stream.on("ready", () => pruneLogFiles(dir, fileLimit));
  rollStream = stream;
  destFailed = false;
  schedulePrune(dir, fileLimit);
  return {
    write(chunk: string) {
      rememberChunk(chunk);
      if (listLogFiles(dir).length > fileLimit) pruneLogFiles(dir, fileLimit);
      if (failWrites) {
        reportWriteFailure(new Error("log write failed"));
        writeStderr(chunk);
        return true;
      }
      if (destFailed) {
        writeStderr(chunk);
        return true;
      }
      try {
        return stream.write(chunk);
      } catch (error) {
        fallbackDestination(error);
        return true;
      }
    },
  };
}

/** 初始化文件日志；重复调用复用同一次启动。 */
export function initLogger(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const destination = await openDestination();
        logger = pino({
          level: config.logLevel,
          base: undefined,
          timestamp: pino.stdTimeFunctions.isoTime,
        }, destination);
      } catch (error) {
        reportWriteFailure(error);
        logger = pino({
          level: config.logLevel,
          base: undefined,
          timestamp: pino.stdTimeFunctions.isoTime,
        }, { write(chunk: string) { writeStderr(chunk); return true; } });
      }
      while (pending.length) pending.shift()?.();
    })();
  }
  return initPromise;
}

/** 刷盘，供测试和退出前读取完整文件。滚动重开期间 fd 未就绪时跳过同步刷盘。 */
export function flushLogs(): void {
  try {
    logger?.flush();
    const stream = rollStream as (RollStream & { fd?: number }) | null;
    if (stream?.flushSync && (stream.fd === undefined || stream.fd >= 0)) stream.flushSync();
  } catch (error) {
    reportWriteFailure(error);
  }
}

/** 关闭滚动流，测试切换目录时使用。 */
export async function closeLogger(): Promise<void> {
  flushLogs();
  try { rollStream?.end?.(); } catch (error) { reportWriteFailure(error); }
  logger = null;
  rollStream = null;
  initPromise = null;
  destFailed = false;
  recentChunks.length = 0;
}

/** 测试用：模拟滚动目标在 write 返回后发出的异步 error。 */
export function emitLogDestinationErrorForTests(error: unknown = new Error("log destination failed")): void {
  rollStream?.emit?.("error", error);
}

/** 测试用：降低滚动阈值、模拟写失败或恢复默认。 */
export async function configureLoggerForTests(options?: {
  size?: string | number;
  count?: number;
  failWrites?: boolean;
}): Promise<void> {
  await closeLogger();
  rollSize = options?.size ?? LOG_ROLL_SIZE;
  fileLimit = options?.count ?? LOG_FILE_LIMIT;
  failWrites = options?.failWrites === true;
  await initLogger();
}

/** 写一条已消毒的结构化日志；失败不影响调用方。 */
export function logEvent(level: "info" | "warn" | "error", event: string, fields: LogFields = {}): void {
  const payload = { event, ...(sanitizeFields(fields) as LogFields) };
  /** 真正写入已初始化的 logger。 */
  const write = (): void => {
    try {
      logger?.[level](payload);
    } catch (error) {
      reportWriteFailure(error);
      writeStderr(JSON.stringify({ level, ...payload }));
    }
  };
  if (logger) {
    write();
    return;
  }
  pending.push(write);
  void initLogger().catch((error) => {
    reportWriteFailure(error);
    writeStderr(JSON.stringify({ level, ...payload }));
  });
}

void initLogger();

/** 给每个请求分配 requestId，并在完成或中断时各记一次访问日志。 */
export function requestLogMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  const started = Date.now();
  let finished = false;
  let logged = false;
  /** 访问日志只写一次，finish 与 close 同时出现也不重复。 */
  const writeAccess = (): void => {
    if (logged) return;
    logged = true;
    const durationMs = Date.now() - started;
    const uid = (req as Request & { auth?: { uid?: number } }).auth?.uid;
    logEvent("info", "http_request", {
      requestId,
      method: req.method,
      path: String(req.originalUrl || req.url || "").split("?")[0],
      status: res.statusCode,
      ...durationFields(durationMs, SLOW_HTTP_MS),
      ...(typeof uid === "number" ? { uid } : {}),
    });
  };
  res.on("finish", () => {
    finished = true;
    writeAccess();
  });
  res.on("close", () => {
    if (!finished) {
      const durationMs = Date.now() - started;
      const uid = (req as Request & { auth?: { uid?: number } }).auth?.uid;
      logEvent("info", "http_client_disconnect", {
        requestId,
        method: req.method,
        path: String(req.originalUrl || req.url || "").split("?")[0],
        ...durationFields(durationMs, SLOW_HTTP_MS),
        ...(typeof uid === "number" ? { uid } : {}),
      });
    }
    writeAccess();
  });
  next();
}

/** 判断是否为 JSON 解析失败，body-parser 会把原文挂在 error.body 上。 */
export function isJsonParseError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { type?: string; status?: number; body?: unknown };
  return value.type === "entity.parse.failed" || (error instanceof SyntaxError && "body" in value);
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}
