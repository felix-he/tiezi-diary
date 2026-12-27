/** 微信 access_token 与小程序码；token 进程内缓存。 */
import { config } from "./config";
import { logEvent, sanitizeError } from "./logger";

type TokenCache = { token: string; expiresAt: number };

let cache: TokenCache | null = null;

export async function getAccessToken(): Promise<string> {
  if (!config.wxAppId || !config.wxSecret) {
    throw Object.assign(new Error("missing WX_APPID/WX_SECRET"), { status: 503, kind: "config" });
  }
  const now = Date.now();
  if (cache && now < cache.expiresAt - 60_000) return cache.token;
  const url =
    `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential` +
    `&appid=${encodeURIComponent(config.wxAppId)}&secret=${encodeURIComponent(config.wxSecret)}`;
  let resp: Response;
  try {
    resp = await fetch(url);
  } catch (error) {
    logEvent("error", "wx_api_fail", { api: "access_token", error: sanitizeError(error) });
    throw error;
  }
  const data = (await resp.json()) as {
    access_token?: string;
    expires_in?: number;
    errcode?: number;
    errmsg?: string;
  };
  if (!data.access_token) {
    const error = Object.assign(new Error(data.errmsg || "access_token failed"), {
      status: 502,
      code: data.errcode,
    });
    logEvent("error", "wx_api_fail", { api: "access_token", error: sanitizeError(error) });
    throw error;
  }
  cache = {
    token: data.access_token,
    expiresAt: now + (data.expires_in || 7200) * 1000,
  };
  return cache.token;
}

/** 返回 PNG buffer；失败抛错供前端降级占位码。 */
export async function getUnlimitedWxaCode(opts: {
  scene: string;
  page?: string;
}): Promise<Buffer> {
  const token = await getAccessToken();
  const scene = opts.scene.slice(0, 32);
  const page = opts.page || "pages/home/index";
  const url = `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${encodeURIComponent(token)}`;
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scene,
        page,
        check_path: false,
        env_version: "release",
        width: 280,
      }),
    });
  } catch (error) {
    logEvent("error", "wx_api_fail", { api: "wxacode", error: sanitizeError(error) });
    throw error;
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  // 微信错误时返回 JSON
  if (buf[0] === 0x7b /* { */) {
    const err = JSON.parse(buf.toString("utf8")) as { errcode?: number; errmsg?: string };
    const error = Object.assign(new Error(err.errmsg || "wxacode failed"), {
      status: 502,
      code: err.errcode,
    });
    logEvent("error", "wx_api_fail", { api: "wxacode", error: sanitizeError(error) });
    throw error;
  }
  return buf;
}
