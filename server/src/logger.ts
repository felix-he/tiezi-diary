/**
 * 进程内 JSON 日志：按日或 20MB 滚动；warn/error 双写 error.*；按保留天数与总大小裁剪。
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
/** 默认保留日历天数（含今天）。 */
export const LOG_RETAIN_DAYS = 7;
/** app 与 error 日志合计体积上限（字节）。 */
export const LOG_SIZE_CAP_BYTES = 512 * 1024 * 1024;
/** pino-roll 仅用于按日/大小切分，不把 count 当作保留策略。 */
const ROLL_SEGMENT_LIMIT = 10_000;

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
let appRollStream: RollStream | null = null;
let errorRollStream: RollStream | null = null;
let initPromise: Promise<void> | null = null;
let rollSize: string | number = LOG_ROLL_SIZE;
let retainDays = LOG_RETAIN_DAYS;
let sizeCapBytes = LOG_SIZE_CAP_BYTES;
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

const MANAGED_LOG_RE = /^(app|error)\.(\d{4}-\d{2}-\d{2})/;

/** 列出应用与告警日志文件（不含 nssm 等其它路径）。 */
export function listManagedLogFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => (name.startsWith("app.") || name.startsWith("error.")) && name.endsWith(".log"))
    .map((name) => path.join(dir, name));
}

/** 从文件名取 yyyy-MM-dd；无法解析时返回 null。 */
function ymdFromLogBasename(filePath: string): string | null {
  const match = path.basename(filePath).match(MANAGED_LOG_RE);
  return match?.[2] ?? null;
}

/** 保留天数含今天：早于该 yyyy-MM-dd 的文件可按日期删除。 */
export function retentionCutoffYmd(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type LogFileMeta = { file: string; sortKey: string; mtimeMs: number; size: number };

function metaForLogFile(file: string): LogFileMeta {
  const stat = fs.statSync(file);
  const ymd = ymdFromLogBasename(file);
  return {
    file,
    sortKey: ymd ?? new Date(stat.mtimeMs).toISOString().slice(0, 10),
    mtimeMs: stat.mtimeMs,
    size: stat.size,
  };
}

/** 按文件名日期或 mtime 删除超过保留期的 app/error 日志。 */
export function pruneLogsByAge(dir: string, days: number): void {
  const cutoff = retentionCutoffYmd(days);
  const cutoffStart = new Date(`${cutoff}T00:00:00`).getTime();
  for (const file of listManagedLogFiles(dir)) {
    const ymd = ymdFromLogBasename(file);
    let tooOld = false;
    if (ymd) tooOld = ymd < cutoff;
    else tooOld = fs.statSync(file).mtimeMs < cutoffStart;
    if (!tooOld) continue;
    try { fs.unlinkSync(file); } catch { /* 占用中则留给后续重试 */ }
  }
}

/** 在按日保留之后，若 app+error 总体积仍超限则从最旧文件删起。 */
export function pruneLogsBySizeCap(dir: string, capBytes: number): void {
  let files = listManagedLogFiles(dir).map(metaForLogFile);
  let total = files.reduce((sum, item) => sum + item.size, 0);
  files.sort((a, b) => (a.sortKey === b.sortKey ? a.mtimeMs - b.mtimeMs : a.sortKey.localeCompare(b.sortKey)));
  while (total > capBytes && files.length > 0) {
    const oldest = files.shift();
    if (!oldest) break;
    try {
      fs.unlinkSync(oldest.file);
      total -= oldest.size;
    } catch {
      /* 跳过无法删除的文件 */
    }
  }
}

/** 先按天数、再按体积上限裁剪日志目录。 */
export function pruneLogRetention(dir: string, days = retainDays, capBytes = sizeCapBytes): void {
  pruneLogsByAge(dir, days);
  pruneLogsBySizeCap(dir, capBytes);
}

/** 文件仍被占用或新文件尚未出现时延后重试裁剪。 */
function schedulePrune(dir: string): void {
  setTimeout(() => {
    try { pruneLogRetention(dir); } catch (error) { reportWriteFailure(error); }
  }, 200).unref();
}

/** 等到滚动目标真正落出新文件后再裁剪。 */
async function pruneAfterRoll(dir: string, before: number): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    if (listManagedLogFiles(dir).length > before) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  pruneLogRetention(dir);
}

/** 解析单行 JSON 的 pino level；解析失败返回 null。 */
function lineLevel(chunk: string): number | null {
  const line = chunk.trim();
  if (!line) return null;
  try {
    const row = JSON.parse(line) as { level?: unknown };
    return typeof row.level === "number" ? row.level : null;
  } catch {
    return null;
  }
}

/** 创建 app 与 error 双滚动目标；失败时退回 stderr。 */
async function openDestination(): Promise<DestinationStream> {
  const dir = config.logDir;
  fs.mkdirSync(dir, { recursive: true });
  pruneLogRetention(dir);
  const before = listManagedLogFiles(dir).length;
  const buildRoll = require("pino-roll") as RollFactory;
  const rollOpts = {
    frequency: "daily" as const,
    dateFormat: "yyyy-MM-dd",
    size: rollSize,
    mkdir: true,
    limit: { count: ROLL_SEGMENT_LIMIT, removeOtherLogFiles: false },
  };
  const appStream = await buildRoll({ file: path.join(dir, "app"), ...rollOpts });
  const errStream = await buildRoll({ file: path.join(dir, "error"), ...rollOpts });
  const bindErrors = (stream: RollStream): void => {
    stream.on("error", (error: unknown) => fallbackDestination(error));
    stream.on("cleanup-complete", () => pruneLogRetention(dir));
    stream.on("ready", () => pruneLogRetention(dir));
  };
  bindErrors(appStream);
  bindErrors(errStream);
  await pruneAfterRoll(dir, before);
  appRollStream = appStream;
  errorRollStream = errStream;
  destFailed = false;
  schedulePrune(dir);
  const writeTo = (stream: RollStream, chunk: string): void => {
    try {
      stream.write(chunk);
    } catch (error) {
      fallbackDestination(error);
    }
  };
  return {
    write(chunk: string) {
      rememberChunk(chunk);
      pruneLogRetention(dir);
      if (failWrites) {
        reportWriteFailure(new Error("log write failed"));
        writeStderr(chunk);
        return true;
      }
      if (destFailed) {
        writeStderr(chunk);
        return true;
      }
      writeTo(appStream, chunk);
      const level = lineLevel(chunk);
      if (level !== null && level >= 40) writeTo(errStream, chunk);
      return true;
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
    for (const stream of [appRollStream, errorRollStream]) {
      const s = stream as (RollStream & { fd?: number }) | null;
      if (s?.flushSync && (s.fd === undefined || s.fd >= 0)) s.flushSync();
    }
  } catch (error) {
    reportWriteFailure(error);
  }
}

/** 关闭滚动流，测试切换目录时使用。 */
export async function closeLogger(): Promise<void> {
  flushLogs();
  for (const stream of [appRollStream, errorRollStream]) {
    try { stream?.end?.(); } catch (error) { reportWriteFailure(error); }
  }
  logger = null;
  appRollStream = null;
  errorRollStream = null;
  initPromise = null;
  destFailed = false;
  recentChunks.length = 0;
}

/** 测试用：模拟滚动目标在 write 返回后发出的异步 error。 */
export function emitLogDestinationErrorForTests(error: unknown = new Error("log destination failed")): void {
  appRollStream?.emit?.("error", error);
}

/** 测试用：降低滚动阈值、调整保留策略、模拟写失败或恢复默认。 */
export async function configureLoggerForTests(options?: {
  size?: string | number;
  retainDays?: number;
  sizeCapMiB?: number;
  failWrites?: boolean;
}): Promise<void> {
  await closeLogger();
  rollSize = options?.size ?? LOG_ROLL_SIZE;
  retainDays = options?.retainDays ?? LOG_RETAIN_DAYS;
  sizeCapBytes = options?.sizeCapMiB != null ? options.sizeCapMiB * 1024 * 1024 : LOG_SIZE_CAP_BYTES;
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

retainDays = config.logRetainDays;
sizeCapBytes = config.logSizeCapMiB * 1024 * 1024;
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