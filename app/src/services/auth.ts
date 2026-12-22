/**
 * 微信登录与会话：wx.login → `/api/auth/login`，换号时 `detectIdentity` + `resetAccountLocalState`。
 */
import { apiRequest, clearToken, setToken, hasSession, isRecord } from "./api";
import { detectIdentity } from "@/data/account-identity";
import {
  getProfile,
  getUser,
  isGateDone,
  patchProfile,
  ensureAccountCache,
  resetAccountLocalState,
  saveUser,
  setGateDone,
} from "@/data/store";
import type { LocalUser } from "@/seed/types";
import type { PenStyle } from "@/contracts";
import { getOrCreateInstallId } from "@/services/install-id";

export { hasSession };

interface WechatLoginResponse {
  token: string;
  openid: string;
  uid: number;
  isNew: boolean;
  onboarded: boolean;
  penStyle: PenStyle;
  profile: { nick: string; years: string; goal: string; avatar: string };
}

/** 校验身份、令牌和现有引导档案。 */
function isWechatLoginResponse(value: unknown): value is WechatLoginResponse {
  if (!isRecord(value) || !isRecord(value.profile)) return false;
  return (
    typeof value.token === "string" &&
    typeof value.openid === "string" &&
    typeof value.uid === "number" &&
    Number.isFinite(value.uid) &&
    typeof value.isNew === "boolean" &&
    typeof value.onboarded === "boolean" &&
    (value.penStyle === "gentle" ||
      value.penStyle === "sharp" ||
      value.penStyle === "quiet") &&
    typeof value.profile.nick === "string" &&
    typeof value.profile.years === "string" &&
    typeof value.profile.goal === "string" &&
    typeof value.profile.avatar === "string"
  );
}

/** 为无微信会话的本机游客分配独立身份。 */
function newUserId(): string {
  return `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 向微信换取短时登录码。 */
function wxLoginCode(): Promise<string> {
  // #ifdef H5
  if (
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mockWxLogin") === "1"
  ) {
    return Promise.resolve("mock-wx-login-code");
  }
  // #endif

  return new Promise((resolve, reject) => {
    uni.login({
      provider: "weixin",
      success: (res) => {
        if (res.code) resolve(res.code);
        else reject(new Error("no login code"));
      },
      fail: (err) => reject(err),
    });
  });
}

export type LoginResult = {
  user: LocalUser;
  loginOk: boolean;
  online: boolean;
  isNew?: boolean;
  onboarded?: boolean;
};

/** 建立会话并应用服务器账号档案。 */
async function wechatLoginOnce(): Promise<LoginResult> {
  let code = "";
  try {
    code = await wxLoginCode();
  } catch {
    /* tourist / deny */
  }

  if (code) {
    try {
      const data = await apiRequest<WechatLoginResponse>({
        path: "/api/auth/login",
        method: "POST",
        data: { code, installId: getOrCreateInstallId() },
        auth: false,
        validate: isWechatLoginResponse,
      });
      const user: LocalUser = {
        userId: String(data.uid),
        openid: data.openid,
        loginAt: new Date().toISOString(),
      };
      // 登录期间本机身份可能恢复可读，读取完成后再判断是否换号。
      if (!ensureAccountCache()) throw new Error("account cache unavailable");
      const kind = detectIdentity(getUser(), user);
      if (kind === "switch") {
        // 清空旧凭据后，才允许落盘新身份和新令牌。
        setToken("");
        resetAccountLocalState();
      }
      saveUser(user);
      setToken(data.token);
      patchProfile({
        nick: data.profile.nick,
        years: data.profile.years,
        goal: data.profile.goal,
        avatarPath: data.profile.avatar || undefined,
        penStyle: data.penStyle,
      });
      const onboarded = data.onboarded;
      if (onboarded) {
        setGateDone(true);
      } else if (kind === "switch") {
        setGateDone(false);
      } else if (isGateDone()) {
        try {
          await syncProfileToServer({ onboarded: true });
        } catch {
          /* offline ok */
        }
      }
      return { user, loginOk: true, online: true, isNew: data.isNew, onboarded };
    } catch {
      /* fall through offline */
    }
  }

  clearToken();
  // 存储持续不可读时，游客身份只用于本次离线会话，避免覆盖原账号。
  const canPersist = ensureAccountCache();
  let user = getUser();
  if (!user?.userId) {
    user = { userId: newUserId(), loginAt: new Date().toISOString() };
    if (canPersist) {
      try {
        saveUser(user);
      } catch {
        // 首次离线启动且本机写满，继续使用本次临时身份。
      }
    }
  }
  return { user, loginOk: Boolean(code), online: false };
}

let sessionPromise: Promise<LoginResult> | null = null;

/** 启动与首页共用同一登录 Promise，避免 gate 读到登录前的空状态。 */
export function ensureSession(): Promise<LoginResult> {
  if (!sessionPromise) sessionPromise = wechatLoginOnce();
  return sessionPromise;
}

/** wx.login → 后端换 openid+JWT；失败则保留本地 userId 离线模式。 */
export function wechatLogin(): Promise<LoginResult> {
  sessionPromise = wechatLoginOnce();
  return sessionPromise;
}

export type RefreshSessionDeps = {
  hasSession: () => boolean;
  wechatLogin: () => Promise<LoginResult>;
};

/** 无会话时补一次登录；有会话则不重复登录。 */
export async function refreshSessionIfNeeded(
  deps?: Partial<RefreshSessionDeps>,
): Promise<boolean> {
  const checkSession = deps?.hasSession ?? hasSession;
  const login = deps?.wechatLogin ?? wechatLogin;
  if (checkSession()) return true;
  await login();
  return checkSession();
}

/** 同步当前用户已有的本机档案和引导进度。 */
export async function syncProfileToServer(opts?: { onboarded?: boolean }): Promise<void> {
  if (!hasSession()) return;
  const p = getProfile();
  await apiRequest({
    path: "/api/user/profile",
    method: "PUT",
    data: {
      nick: p.nick,
      years: p.years,
      goal: p.goal,
      avatar: p.avatarPath || "",
      ...(opts?.onboarded ? { onboarded: true } : {}),
    },
    validate: isRecord,
  });
}
