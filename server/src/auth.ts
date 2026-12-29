/**
 * JWT 鉴权与微信 code 登录。
 * `authRequired` 校验 Bearer 并加载 `users` 行到 `req.user`。
 */
import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "./config";
import { getDb, nowIso, type UserRow } from "./db";
import { logEvent, sanitizeError } from "./logger";
import { normalizePenStyle, type PenStyle } from "./pen-style";
import { ensureAutoGrantTrialPack } from "./billing/trial-packs";

export type AuthPayload = { openid: string; uid: number };

export type AuthedRequest = Request & { auth?: AuthPayload; user?: UserRow };

/** 以已验证的微信身份签发账号令牌。 */
export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "30d" });
}

/** Express 中间件：无 token / 无效 / 用户已删 → 401。 */
export function authRequired(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    res.status(401).json({ error: "unauthorized", message: "missing token" });
    return;
  }
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as AuthPayload;
    req.auth = decoded;
    const user = getDb().prepare("SELECT * FROM users WHERE id = ?").get(decoded.uid) as UserRow | undefined;
    if (!user || user.openid !== decoded.openid) {
      res.status(401).json({ error: "unauthorized", message: "user gone" });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: "unauthorized", message: "invalid token" });
  }
}

/**
 * MOCK 且带 installId 时用安装身份；否则仍用 code（单测多用户）。真微信不走此分支。
 *
 * 配置了 MOCK_WX_OPENID 时直接返回该 openid：开发者工具清缓存会重置 installId，
 * 固定 openid 让开发环境始终是同一个人，能一直看到自己的历史记录。
 */
export function mockOpenidFromCode(code: string, installId?: string): string {
  if (config.mockWx && config.mockWxOpenid) return config.mockWxOpenid;
  const seed =
    config.mockWx && installId && String(installId).trim()
      ? String(installId).trim()
      : code || "anon";
  return `mock_${crypto.createHash("sha1").update(seed).digest("hex").slice(0, 16)}`;
}

/** 将小程序登录码换成微信身份，开发 mock 走本地派生。 */
async function code2session(
  code: string,
  installId?: string,
): Promise<{ openid: string; session_key?: string }> {
  if (config.mockWx || !config.wxAppId || !config.wxSecret) {
    return { openid: mockOpenidFromCode(code, installId) };
  }
  const url =
    `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(config.wxAppId)}` +
    `&secret=${encodeURIComponent(config.wxSecret)}` +
    `&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;
  let resp: globalThis.Response;
  try {
    resp = await fetch(url);
  } catch (error) {
    logEvent("error", "wx_api_fail", { api: "code2session", error: sanitizeError(error) });
    throw error;
  }
  const data = (await resp.json()) as { openid?: string; session_key?: string; errcode?: number; errmsg?: string };
  if (!data.openid) {
    const error = Object.assign(new Error(data.errmsg || "code2session failed"), {
      status: 400,
      code: data.errcode,
    });
    logEvent("error", "wx_api_fail", { api: "code2session", error: sanitizeError(error) });
    throw error;
  }
  return { openid: data.openid, session_key: data.session_key };
}

/** wx.login code → JWT；新用户插入 users，老用户刷新 last_login_at。 */
export async function loginWithCode(code: string, installId?: string): Promise<{
  token: string;
  openid: string;
  uid: number;
  isNew: boolean;
  onboarded: boolean;
  profile: { nick: string; years: string; goal: string; avatar: string };
  penStyle: PenStyle;
}> {
  const { openid } = await code2session(code, installId);
  const database = getDb();
  const existing = database.prepare("SELECT * FROM users WHERE openid = ?").get(openid) as UserRow | undefined;
  const ts = nowIso();
  let user: UserRow;
  let isNew = false;
  if (existing) {
    database.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(ts, existing.id);
    user = { ...existing, last_login_at: ts };
  } else {
    const info = database
      .prepare(
        `INSERT INTO users (openid, nickname, years, goal, avatar, onboarded, created_at, last_login_at)
         VALUES (?, '', '', '', '', 0, ?, ?)`
      )
      .run(openid, ts, ts);
    user = database.prepare("SELECT * FROM users WHERE id = ?").get(Number(info.lastInsertRowid)) as UserRow;
    isNew = true;
  }
  try {
    ensureAutoGrantTrialPack(user.id);
  } catch (error) {
    logEvent("error", "trial_pack_grant_fail", { uid: user.id, error: sanitizeError(error) });
  }
  user = ensureOnboardedFromContent(user);
  const token = signToken({ openid, uid: user.id });
  const penStyle = normalizePenStyle(user.pen_style);
  return {
    token,
    openid,
    uid: user.id,
    isNew,
    onboarded: Boolean(user.onboarded),
    penStyle,
    profile: {
      nick: user.nickname || "铁子",
      years: user.years,
      goal: user.goal,
      avatar: user.avatar,
    },
  };
}

/** 用户有已保存训练记录但 onboarded=0 时，登录侧自动升为已引导。 */
function ensureOnboardedFromContent(user: UserRow): UserRow {
  if (Number(user.onboarded)) return { ...user, onboarded: 1 };
  const entry = getDb().prepare("SELECT id FROM journal_documents WHERE user_id=? LIMIT 1").get(user.id) as
    | { id?: number }
    | undefined;
  if (!entry?.id) return { ...user, onboarded: 0 };
  getDb().prepare("UPDATE users SET onboarded = 1 WHERE id = ?").run(user.id);
  return { ...user, onboarded: 1 };
}
