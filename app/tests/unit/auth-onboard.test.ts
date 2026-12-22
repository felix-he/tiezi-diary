import "../setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetUniStorage } from "../setup";

const setGateDone = vi.fn();
const isGateDone = vi.fn(() => false);
const patchProfile = vi.fn();
const saveUser = vi.fn();
const getUser = vi.fn<() => { userId: string; openid?: string } | null>(() => null);
const getProfile = vi.fn(() => ({ nick: "铁子", years: "", goal: "", streakDays: 0, encourageCount: 0 }));
const resetAccountLocalState = vi.fn();
const apiRequest = vi.fn();
const hasSession = vi.fn(() => true);
const setToken = vi.fn();
const clearToken = vi.fn();
const uniLogin = vi.fn((opts: { success: (r: { code: string }) => void }) => {
  opts.success({ code: "wx-code" });
});

vi.mock("@/data/store", () => ({
  setGateDone: (...args: unknown[]) => setGateDone(...args),
  isGateDone: () => isGateDone(),
  patchProfile: (p: unknown) => patchProfile(p),
  saveUser: (u: unknown) => saveUser(u),
  getUser: () => getUser(),
  getProfile: () => getProfile(),
  resetAccountLocalState: () => resetAccountLocalState(),
  ensureAccountCache: () => true,
  restoreAccountRecords: () => undefined,
}));

vi.mock("@/services/api", () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  isRecord: (value: unknown) =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value),
  setToken: (t: string) => setToken(t),
  clearToken: () => clearToken(),
  hasSession: () => hasSession(),
}));

import { wechatLogin } from "@/services/auth";

function loginBody(over: Record<string, unknown> = {}) {
  return {
    token: "t",
    openid: "o1",
    uid: 2,
    isNew: false,
    onboarded: true,
    penStyle: "gentle",
    profile: { nick: "阿强", years: "3 年", goal: "增肌", avatar: "" },
    ...over,
  };
}

function profilePuts() {
  return apiRequest.mock.calls.filter(
    (c) => (c[0] as { path?: string }).path === "/api/user/profile"
  );
}

describe("wechatLogin onboarded", () => {
  beforeEach(() => {
    resetUniStorage();
    setGateDone.mockClear();
    isGateDone.mockReturnValue(false);
    patchProfile.mockClear();
    saveUser.mockClear();
    resetAccountLocalState.mockClear();
    getUser.mockReturnValue(null);
    apiRequest.mockReset();
    uniLogin.mockClear();
    vi.stubGlobal("window", { location: { search: "" } });
    Object.assign(uni, { login: uniLogin });
  });

  it("uses the fixed development code only when the H5 query flag is enabled", async () => {
    vi.stubGlobal("window", { location: { search: "?mockWxLogin=1" } });
    apiRequest.mockResolvedValue(loginBody());

    await wechatLogin();

    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/auth/login",
        data: expect.objectContaining({ code: "mock-wx-login-code" }),
      }),
    );
    expect(uniLogin).not.toHaveBeenCalled();
  });

  it("uses uni.login when the development query flag is disabled", async () => {
    vi.stubGlobal("window", { location: { search: "?mockWxLogin=0" } });
    apiRequest.mockResolvedValue(loginBody());

    await wechatLogin();

    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/auth/login",
        data: expect.objectContaining({ code: "wx-code" }),
      }),
    );
    expect(uniLogin).toHaveBeenCalledTimes(1);
  });

  it("sets gate done when login returns onboarded", async () => {
    apiRequest.mockResolvedValue(loginBody());
    const r = await wechatLogin();
    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/auth/login",
        data: expect.objectContaining({
          code: "wx-code",
          installId: expect.stringMatching(/^inst-/),
        }),
      }),
    );
    expect(r.online).toBe(true);
    expect(r.onboarded).toBe(true);
    expect(setGateDone).toHaveBeenCalledWith(true);
    expect(resetAccountLocalState).not.toHaveBeenCalled();
    expect(patchProfile).toHaveBeenCalledWith(
      expect.objectContaining({ nick: "阿强", years: "3 年", goal: "增肌" })
    );
  });

  it("does not set gate for new account on fresh device", async () => {
    apiRequest.mockResolvedValue(
      loginBody({
        openid: "o2",
        uid: 3,
        isNew: true,
        onboarded: false,
        profile: { nick: "铁子", years: "", goal: "", avatar: "" },
      })
    );
    await wechatLogin();
    expect(setGateDone).not.toHaveBeenCalled();
    expect(resetAccountLocalState).not.toHaveBeenCalled();
  });

  it("wipes local state on account switch and does not PUT onboarded", async () => {
    getUser.mockReturnValue({ userId: "10", openid: "o-a" });
    isGateDone.mockReturnValue(true);
    apiRequest.mockResolvedValue(
      loginBody({
        openid: "o-b",
        uid: 12,
        isNew: true,
        onboarded: false,
        profile: { nick: "铁子", years: "", goal: "", avatar: "" },
      })
    );
    await wechatLogin();
    expect(resetAccountLocalState).toHaveBeenCalledTimes(1);
    expect(setGateDone).toHaveBeenCalledWith(false);
    expect(profilePuts()).toHaveLength(0);
  });

  it("does not wipe on same openid", async () => {
    getUser.mockReturnValue({ userId: "2", openid: "o1" });
    apiRequest.mockResolvedValue(loginBody());
    await wechatLogin();
    expect(resetAccountLocalState).not.toHaveBeenCalled();
    expect(setGateDone).toHaveBeenCalledWith(true);
  });

  it("does not wipe when binding guest to server", async () => {
    getUser.mockReturnValue({ userId: "u-offline1" });
    isGateDone.mockReturnValue(true);
    apiRequest.mockResolvedValue(
      loginBody({
        openid: "o-new",
        uid: 8,
        isNew: true,
        onboarded: false,
        profile: { nick: "铁子", years: "", goal: "", avatar: "" },
      })
    );
    await wechatLogin();
    expect(resetAccountLocalState).not.toHaveBeenCalled();
    expect(profilePuts()).toHaveLength(1);
    expect((profilePuts()[0][0] as { data: { onboarded?: boolean } }).data.onboarded).toBe(
      true
    );
  });
});
