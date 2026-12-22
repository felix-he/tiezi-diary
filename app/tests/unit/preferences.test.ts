/** 验证代笔风格串行提交、换号和离线恢复。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetUniStorage } from "../setup";

const { request, hasSession } = vi.hoisted(() => ({
  request: vi.fn(),
  hasSession: vi.fn(),
}));

vi.mock("@/services/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/services/api")>(),
  apiRequest: request,
  hasSession,
}));

let store: typeof import("@/data/store");
let sync: typeof import("@/services/preferences");

/** 重新加载模块以读取落盘档案。 */
async function reload() {
  vi.resetModules();
  store = await import("@/data/store");
  sync = await import("@/services/preferences");
}

beforeEach(async () => {
  resetUniStorage();
  request.mockReset();
  hasSession.mockReturnValue(true);
  await reload();
  store.saveUser({ userId: "A" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("代笔风格按账号串行提交", () => {
  it("连续点选合并到最后一次，失败保留最近一次服务端确认的风格", async () => {
    request.mockResolvedValueOnce({ penStyle: "sharp" }).mockRejectedValueOnce(new Error("offline"));
    const first = sync.patchPenStyle("sharp");
    sync.patchPenStyle("gentle");
    const last = sync.patchPenStyle("quiet");
    expect(request).toHaveBeenCalledTimes(1);
    expect(await last).toBe(false);
    expect(await first).toBe(false);
    expect(request.mock.calls.map(([options]) => options.data.penStyle)).toEqual(["sharp", "quiet"]);
    expect(store.getProfile().penStyle).toBe("sharp");
    request.mockResolvedValue({ penStyle: "quiet" });
    expect(await sync.patchPenStyle("quiet")).toBe(true);
    await reload();
    expect(store.getProfile().penStyle).toBe("quiet");
  });

  it("换号时清空风格，新账号独立提交，旧回执及排队选择失效", async () => {
    store.saveUser({ userId: "17", openid: "A" });
    store.patchProfile({ penStyle: "sharp" });
    let resolveOld!: (value: { penStyle: string }) => void;
    request.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ penStyle: "gentle" });
    const old = sync.patchPenStyle("quiet");
    sync.patchPenStyle("sharp");
    store.resetAccountLocalState();
    store.saveUser({ userId: "17", openid: "B" });
    expect(store.getProfile().penStyle).toBeUndefined();
    expect(await sync.patchPenStyle("gentle")).toBe(true);
    resolveOld({ penStyle: "quiet" });
    expect(await old).toBe(false);
    expect(request).toHaveBeenCalledTimes(2);
    expect(store.getProfile().penStyle).toBe("gentle");
  });

  it("离线时保留已确认值", async () => {
    store.patchProfile({ penStyle: "gentle" });
    hasSession.mockReturnValue(false);
    expect(await sync.patchPenStyle("sharp")).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(store.getProfile().penStyle).toBe("gentle");
  });
});
