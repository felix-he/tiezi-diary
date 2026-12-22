/**
 * 小程序 HTTP 层：JWT 存储、离线标记、`uni.request` 封装。
 * 业务模块须静态 import，勿在 mp-weixin 使用动态 import。
 */
import { env } from "@/config";

const TOKEN_KEY = "tiezi.api_token";
const OFFLINE_KEY = "tiezi.offline";

export class ApiError extends Error {
  status: number;
  code: string;
  body: unknown;

  /** 同时保留业务提示、HTTP 状态与原始响应。 */
  constructor(status: number, message: string, code = "api_error", body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** 响应契约只接收键值对象。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 本机凭据不可读时视为当前没有可用令牌。 */
export function getToken(): string {
  try {
    return String(uni.getStorageSync(TOKEN_KEY) || "");
  } catch {
    return "";
  }
}

/** 存储、换号与登出都使用同一个令牌键。 */
export function setToken(token: string): void {
  uni.setStorageSync(TOKEN_KEY, token || "");
}

/** 清除本机令牌，允许登录流程继续以离线状态运行。 */
export function clearToken(): void {
  try {
    uni.removeStorageSync(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** 旧令牌下的请求迟到时，不能改变新会话的在线状态。 */
export function setOffline(flag: boolean, requestToken?: string): void {
  if (requestToken !== undefined && requestToken !== getToken()) return;
  uni.setStorageSync(OFFLINE_KEY, flag ? "1" : "");
}

/** 返回最近请求记录的离线状态。 */
export function isOffline(): boolean {
  return Boolean(uni.getStorageSync(OFFLINE_KEY));
}

/** 有 JWT 且最近请求未判定离线。 */
export function hasSession(): boolean {
  return Boolean(getToken()) && !isOffline();
}

/** 规范化 API 根地址，业务路径单独添加斜杠。 */
function trimBase(url: string): string {
  return (url || "").replace(/\/+$/, "");
}

/** 将应用内 API 路径拼接为当前环境的地址。 */
export function apiUrl(path: string): string {
  const base = trimBase(env.apiBaseUrl);
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p}`;
}

/** 绑定发起请求时的令牌，并在交付成功响应前检查响应契约。 */
export async function apiRequest<T>(opts: {
  path: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  data?: UniApp.RequestOptions["data"];
  auth?: boolean;
  timeout?: number;
  validate: (value: unknown) => value is T;
}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = opts.auth === false ? undefined : getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Promise<T>((resolve, reject) => {
    uni.request({
      url: apiUrl(opts.path),
      method: opts.method || "GET",
      data: opts.data,
      header: headers,
      timeout: opts.timeout ?? 20000,
      success: (res) => {
        const status = res.statusCode || 0;
        const body: unknown = res.data;
        if (status >= 200 && status < 300) {
          setOffline(false, token);
          if (!opts.validate(body)) {
            reject(new ApiError(status, "invalid API response", "invalid_response", body));
            return;
          }
          resolve(body);
          return;
        }
        const errorBody = isRecord(body) ? body : undefined;
        const msg =
          (typeof errorBody?.message === "string" && errorBody.message) ||
          (typeof errorBody?.error === "string" && errorBody.error) ||
          `http ${status}`;
        const code = typeof errorBody?.error === "string" ? errorBody.error : "http_error";
        reject(new ApiError(status, msg, code, body));
      },
      fail: (err) => {
        setOffline(true, token);
        const errMsg =
          isRecord(err) && typeof err.errMsg === "string" ? err.errMsg : "network fail";
        reject(
          new ApiError(0, errMsg, "network")
        );
      },
    });
  });
}
