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

/** 创建服务并允许集成测试注入铁子模型。 */
export async function createApp(journalModel?: JournalModel): Promise<Express> {
  await ensureDb();

  const app = express();
  app.use(cors({ exposedHeaders: ["Content-Disposition"] }));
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

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[server]", err);
    res.status(500).json({ error: "internal", message: "服务暂时无法完成请求，请稍后重试" });
  });

  return app;
}

if (require.main === module) {
  createApp().then((app) => {
    const onListen = () => {
      const shown = config.host && config.host !== "0.0.0.0" ? config.host : "127.0.0.1";
      console.log(`[tiezi-server] http://${shown}:${config.port}  node=${process.version}`);
      console.log(`[tiezi-server] db=${path.resolve(config.dbPath)} (sqlite WAL)`);
    };
    if (config.host) {
      app.listen(config.port, config.host, onListen);
    } else {
      app.listen(config.port, onListen);
    }
  });

  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    void closeShareBrowser()
      .catch(() => undefined)
      .finally(() => {
        try {
          closeDb();
        } catch {
          /* ignore */
        }
        process.exit(0);
      });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
