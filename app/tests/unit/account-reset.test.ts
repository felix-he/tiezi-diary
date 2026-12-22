/** 验证当前账号档案的隔离和离线身份恢复。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetUniStorage } from "../setup";
import { KEY } from "@/data/store";

let store: typeof import("@/data/store");

describe("账号档案", () => {
  beforeEach(async () => {
    resetUniStorage();
    vi.resetModules();
    uni.setStorageSync(KEY.user, { userId: "A" });
    store = await import("@/data/store");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("首次离线启动且用户键写入失败，返回临时身份", async () => {
    resetUniStorage();
    vi.resetModules();
    const { wechatLogin } = await import("@/services/auth");
    const write = uni.setStorageSync;
    vi.spyOn(uni, "setStorageSync").mockImplementation((key, value) => {
      if (key === KEY.user) throw new Error("storage full");
      write(key, value);
    });
    expect(await wechatLogin()).toMatchObject({ online: false, user: { userId: expect.stringMatching(/^u-/) } });
    expect(uni.getStorageSync(KEY.user)).toBe("");
  });

  it("换号清理旧档案和引导进度", () => {
    store.patchProfile({ nick: "阿强", penStyle: "sharp" });
    store.setGateDone(true);
    store.resetAccountLocalState();
    store.saveUser({ userId: "B" });
    expect(store.getProfile()).toMatchObject({ nick: "铁子" });
    expect(store.getProfile().penStyle).toBeUndefined();
    expect(store.isGateDone()).toBe(false);
  });
});
