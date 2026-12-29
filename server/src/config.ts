/**
 * 运行时配置：从进程 cwd 下 `.env` 加载。
 * `mockWx` 为真时用 code 派生假 openid，数据库存放于持久磁盘。
 */
import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";

const inNodeTest = Boolean(process.env.NODE_TEST_CONTEXT) || process.env.npm_lifecycle_event === "test" || process.argv.includes("--test");
if (!inNodeTest) dotenv.config({ path: path.resolve(process.cwd(), ".env") });

/**
 * 单测强制使用临时库和临时日志目录，隔离 dotenv 指向的开发数据。
 *
 * 同理，MOCK_WX_OPENID 是开发机上的固定身份（让清缓存后仍是同一个人），
 * 单测依赖「不同 installId 派生不同 openid」，必须清掉。
 */
function isolateDbForTests(): void {
  if (!inNodeTest) return;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tiezi-test-"));
  process.env.DB_PATH = path.join(dir, "tiezi.db");
  process.env.LOG_DIR = path.join(dir, "logs");
  process.env.DB_BACKUP_ENABLED = "false";
  process.env.DB_BACKUP_DIR = path.join(dir, "backups");
  delete process.env.MOCK_WX_OPENID;
  process.env.WX_APPID = "";
  process.env.WX_SECRET = "";
  process.env.DEEPSEEK_API_KEY = "";
  process.env.JWT_SECRET = "journal-test-only";
}

isolateDbForTests();

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 正数配置项：缺失、非有限或 <=0 时回退默认值。 */
function positiveNum(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** 正整数配置项：缺失、非整数或 <=0 时回退默认值。 */
function positiveInt(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

const resolvedDbPath = process.env.DB_PATH || path.resolve(process.cwd(), "data", "tiezi.db");

export const config = {
  /** 空字符串 = 监听所有网卡（与原先 app.listen(port) 一致）。生产建议 127.0.0.1。 */
  host: (process.env.HOST || "").trim(),
  port: num(process.env.PORT, 8787),
  jwtSecret: process.env.JWT_SECRET || "dev-insecure-secret",
  wxAppId: process.env.WX_APPID || "",
  wxSecret: process.env.WX_SECRET || "",
  /** 默认模型供应商：DeepSeek 官方 OpenAI 兼容接口。 */
  get deepseekApiKey() {
    return (process.env.DEEPSEEK_API_KEY || "").trim();
  },
  get deepseekBaseUrl() {
    return (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  },
  /** 纯文字回合使用的 DeepSeek 型号。 */
  get deepseekModel() {
    return (process.env.DEEPSEEK_MODEL || "deepseek-flash").trim();
  },
  dbPath: resolvedDbPath,
  /** 在线 SQLite 备份开关：生产默认开启，node:test 单测默认关闭（可由环境变量显式覆盖）。 */
  get dbBackupEnabled() {
    const raw = (process.env.DB_BACKUP_ENABLED || "").trim().toLowerCase();
    if (raw === "") return !inNodeTest;
    return ["1", "true", "yes", "on"].includes(raw);
  },
  /** 备份目录；未配置时默认数据库同级 backups 目录。 */
  get dbBackupDir() {
    const raw = (process.env.DB_BACKUP_DIR || "").trim();
    if (!raw) return path.join(path.dirname(path.resolve(resolvedDbPath)), "backups");
    return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
  },
  /** 北京时间 HH:MM（支持分钟偏移），默认 03:30。 */
  get dbBackupTime() {
    return (process.env.DB_BACKUP_TIME || "03:30").trim() || "03:30";
  },
  /** 备份保留天数，默认 14；清理时至少保留最新 1 份。 */
  get dbBackupRetentionDays() {
    return positiveInt(process.env.DB_BACKUP_RETENTION_DAYS ?? process.env.DB_BACKUP_RETAIN_DAYS, 14);
  },
  /** 应用 JSON 日志目录；相对路径相对进程 cwd。生产默认即 server/logs。 */
  get logDir() {
    const raw = (process.env.LOG_DIR || "logs").trim() || "logs";
    return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
  },
  /** pino 级别，默认 info。 */
  get logLevel() {
    return (process.env.LOG_LEVEL || "info").trim() || "info";
  },
  /** 应用日志按文件名日期保留天数（含今天），默认 7。 */
  get logRetainDays() {
    return positiveNum(process.env.LOG_RETAIN_DAYS, 7);
  },
  /** app 与 error 日志合计体积上限（MiB），默认 512。 */
  get logSizeCapMiB() {
    return positiveNum(process.env.LOG_SIZE_CAP_MIB, 512);
  },
  get mockWx() {
    return process.env.MOCK_WX === "1" || process.env.MOCK_WX === "true";
  },
  /**
   * mock 登录的固定身份（开发用）。非空时，mock 模式直接用这个 openid，
   * 忽略客户端传来的 installId —— 开发者工具清缓存会重置 installId，
   * 固定 openid 让「同一台机器」始终是同一个人，历史记录才留得住。
   * 空 = 保持原行为（按 installId / code 派生）。
   */
  get mockWxOpenid() {
    return (process.env.MOCK_WX_OPENID || "").trim();
  },
  /** 管理后台门禁；空则 /api/admin 返回 503。测试可在运行时改 process.env。 */
  get adminToken() {
    return (process.env.ADMIN_TOKEN || "").trim();
  },
};
