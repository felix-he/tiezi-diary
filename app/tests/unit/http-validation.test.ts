import "../setup";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "@/services/api";

function isObjectWithOk(value: unknown): value is { ok: boolean } {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).ok === "boolean"
  );
}

describe("HTTP response validation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("旧令牌下的网络失败不能将新会话标为离线", async () => {
    let token = "first";
    const setStorageSync = vi.fn();
    vi.stubGlobal("uni", {
      getStorageSync: () => token,
      setStorageSync,
      request: (options: UniApp.RequestOptions) => {
        token = "second";
        options.fail?.({ errMsg: "network fail" });
      },
    });
    await expect(apiRequest({ path: "/api/example", validate: isObjectWithOk })).rejects.toThrow("network fail");
    expect(setStorageSync).not.toHaveBeenCalled();
  });

  it("validates the shared API client's typed responses", async () => {
    const request = vi.fn((options: UniApp.RequestOptions) => {
      options.success?.({
        statusCode: 200,
        data: { ok: true },
        header: {},
        cookies: [],
      });
    });
    vi.stubGlobal("uni", {
      getStorageSync: () => "",
      setStorageSync: vi.fn(),
      request,
    });

    await expect(
      apiRequest({
        path: "/api/example",
        validate: isObjectWithOk,
      })
    ).resolves.toEqual({ ok: true });

    request.mockImplementation((options) => {
      options.success?.({
        statusCode: 200,
        data: { ok: "yes" },
        header: {},
        cookies: [],
      });
    });
    await expect(
      apiRequest({
        path: "/api/example",
        validate: isObjectWithOk,
      })
    ).rejects.toThrow("invalid API response");
  });
});
