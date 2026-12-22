import { describe, expect, it, vi } from "vitest";
import { refreshSessionIfNeeded, type LoginResult } from "@/services/auth";

const stubLogin = (): Promise<LoginResult> =>
  Promise.resolve({ user: { userId: "u1", loginAt: "" }, loginOk: true, online: true });

describe("refreshSessionIfNeeded", () => {
  it("returns true without calling login when a session already exists", async () => {
    const hasSession = vi.fn(() => true);
    const wechatLogin = vi.fn(stubLogin);

    await expect(refreshSessionIfNeeded({ hasSession, wechatLogin })).resolves.toBe(true);

    expect(hasSession).toHaveBeenCalledTimes(1);
    expect(wechatLogin).not.toHaveBeenCalled();
  });

  it("calls login once and returns true when session becomes valid after login", async () => {
    let session = false;
    const hasSession = vi.fn(() => session);
    const wechatLogin = vi.fn(async () => {
      session = true;
      return stubLogin();
    });

    await expect(refreshSessionIfNeeded({ hasSession, wechatLogin })).resolves.toBe(true);

    expect(wechatLogin).toHaveBeenCalledTimes(1);
    expect(hasSession).toHaveBeenCalledTimes(2);
  });

  it("calls login once and returns false when session is still missing after login", async () => {
    const hasSession = vi.fn(() => false);
    const wechatLogin = vi.fn(stubLogin);

    await expect(refreshSessionIfNeeded({ hasSession, wechatLogin })).resolves.toBe(false);

    expect(wechatLogin).toHaveBeenCalledTimes(1);
    expect(hasSession).toHaveBeenCalledTimes(2);
  });
});