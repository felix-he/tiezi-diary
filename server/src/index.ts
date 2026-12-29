/**
 * Express 应用入口。上线时由 HTTPS 反代，私有日记媒体仅由认证 API 读取。
 */
import path from "path";
import cors from "cors";
import express, { type Express } from "express";
import { config } from "./config";
import { ensureDb, closeDb } from "./db";
import { authRouter, userRouter } from "./routes/auth";
import { meRouter } from "./routes/preferences";
import { feedbackRouter } from "./routes/feedback";
import { adminRouter } from "./routes/admin";
import { wxacodeRouter } from "./routes/wxacode";
import { planUsageRouter } from "./routes/plan-usage";
import { createJournalRouter } from "./routes/journal";
import type { JournalModel } from "./journal-model";
import { closeShareBrowser } from "./share-screenshot";
import { startBackupScheduler, stopBackupScheduler } from "./backup";
import {
  flushLogs, initLogger, isJsonParseError, logEvent, requestLogMiddleware, sanitizeError,
} from "./logger";

/** 创建服务并允许集成测试注入铁子模型。 */
export async function createApp(journalModel?: JournalModel): Promise<Express> {
  await initLogger();
  await ensureDb();

  const app = express();
  app.use(cors({ exposedHeaders: ["Content-Disposition", "X-Request-Id"] }));
  /** 解析失败发生在 JSON 中间件内，请求号和完成日志必须先挂上。 */
  app.use(requestLogMiddleware);
  app.use(express.json({ limit: "12mb" }));

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      service: "tiezi-diary-server",
      node: process.version,
      mockWx: config.mockWx,
      hasDeepseek: Boolean(config.deepseekApiKey),
      hasWx: Boolean(config.wxAppId && config.wxSecret),
      db: "sqlite",
    });
  });

  const adminDir = path.resolve(process.cwd(), "public", "admin");
  app.get(["/admin", "/admin/"], (_req, res) => {
    res.sendFile(path.join(adminDir, "index.html"));
  });
  app.use("/admin", express.static(adminDir));
  app.use("/api/auth", authRouter);
  app.use("/api/user", userRouter);
  app.use("/api/me", meRouter);
  app.use("/api/feedback", feedbackRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/wxacode", wxacodeRouter);
  app.use("/api/me/plan-usage", planUsageRouter);
  app.use("/api/journal", createJournalRouter(journalModel));

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (isJsonParseError(err)) {
      logEvent("warn", "json_parse_fail", { requestId: req.requestId, error: sanitizeError(err) });
      res.status(400).json({ error: "bad_request", message: "请求内容无效" });
      return;
    }
    logEvent("error", "http_internal", { requestId: req.requestId, error: sanitizeError(err) });
    res.status(500).json({ error: "internal", message: "服务暂时无法完成请求，请稍后重试" });
  });

  return app;
}

if (require.main === module) {
  createApp().then((app) => {
    const onListen = () => {
      startBackupScheduler();
      const shown = config.host && config.host !== "0.0.0.0" ? config.host : "127.0.0.1";
      console.log(`[tiezi-server] http://${shown}:${config.port}  node=${process.version}`);
      console.log(`[tiezi-server] db=${path.resolve(config.dbPath)} (sqlite WAL)`);
      logEvent("info", "service_start", {
        host: shown, port: config.port, node: process.version, logDir: config.logDir,
      });
    };
    if (config.host) {
      app.listen(config.port, config.host, onListen);
    } else {
      app.listen(config.port, onListen);
    }
  });

  let shuttingDown = false;
  /** 刷日志后关闭分享浏览器和数据库，再退出。 */
  const shutdown = (event: string, code = 0): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopBackupScheduler();
    logEvent(code === 0 ? "info" : "error", event, {});
    flushLogs();
    void closeShareBrowser()
      .catch(() => undefined)
      .finally(() => {
        try {
          closeDb();
        } catch {
          /* ignore */
        }
        process.exit(code);
      });
  };
  process.on("SIGINT", () => shutdown("service_exit"));
  process.on("SIGTERM", () => shutdown("service_exit"));
  process.on("uncaughtException", (error) => {
    logEvent("error", "service_crash", { error: sanitizeError(error) });
    shutdown("service_exit", 1);
  });
  process.on("unhandledRejection", (reason) => {
    logEvent("error", "service_crash", { error: sanitizeError(reason) });
    shutdown("service_exit", 1);
  });
}
