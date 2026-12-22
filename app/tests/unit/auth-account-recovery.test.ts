import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetUniStorage } from "../setup";
import { KEY } from "@/data/store";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/services/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/services/api")>(),
  apiRequest: request,
}));

const previous = { userId: "1", openid: "A" };
const loginFields = { isNew: false, onboarded: false, penStyle: "gentle", profile: { nick: "铁子", years: "", goal: "", avatar: "" } };

describe("微信登录期间恢复本机身份", () => {
  beforeEach(() => {
    vi.resetModules();
    resetUniStorage();
    request.mockReset();
    uni.setStorageSync(KEY.user, previous);
    uni.setStorageSync(KEY.profile, { nick: "A 的档案" });
    Object.assign(uni, {
      login: (options: { success: (result: { code: string }) => void }) => options.success({ code: "wx-code" }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("同 UID 的不同微信身份往返切换，聊天草稿按微信身份隔离", async () => {
    const { wechatLogin } = await import("@/services/auth");
    const { currentAccount } = await import("@/data/store");
    const { archivedTalkDates, emptyTalkLocal, loadTalkSession, saveTalkSession, talkSessionKey } = await import("@/pages/diary/talk-storage");
    const date = "2026-12-15";
    const scope = () => ({ account: currentAccount(), date });
    const session = emptyTalkLocal();
    const keys = [talkSessionKey(scope())];
    saveTalkSession({ ...session, input: "A 的草稿" }, scope());
    Object.assign(uni, { getStorageInfoSync: () => ({ keys }) });
    expect(loadTalkSession(scope()).input).toBe("A 的草稿");
    request.mockResolvedValueOnce({ token: "b", openid: "B", uid: 1, ...loginFields })
      .mockResolvedValueOnce({ token: "a", openid: "A", uid: 1, ...loginFields })
      .mockResolvedValueOnce({ token: "b", openid: "B", uid: 1, ...loginFields })
      .mockResolvedValueOnce({ token: "a", openid: "A", uid: 9, ...loginFields });
    expect((await wechatLogin()).online).toBe(true);
    expect(loadTalkSession(scope()).input).toBeFalsy();
    expect(archivedTalkDates(currentAccount(), "2026-12-16")).toEqual([]);
    saveTalkSession({ ...session, input: "B" }, scope());
    expect((await wechatLogin()).online).toBe(true);
    expect(archivedTalkDates(currentAccount(), "2026-12-16")).toEqual([date]);
    expect(loadTalkSession(scope()).input).toBe("A 的草稿");
    saveTalkSession({ ...session, input: "新的 A" }, scope());
    expect((await wechatLogin()).online).toBe(true);
    expect(loadTalkSession(scope()).input).toBe("B");
    expect((await wechatLogin()).online).toBe(true);
    expect(loadTalkSession(scope()).input).toBe("新的 A");
    expect(uni.getStorageSync(keys[0]).input).toBe("新的 A");
  });

  it("旧凭据无法清空时停止换号并保留原账号", async () => {
    const { setToken } = await import("@/services/api");
    const { wechatLogin } = await import("@/services/auth");
    setToken("a");
    const write = uni.setStorageSync;
    vi.spyOn(uni, "setStorageSync").mockImplementation((key, value) => {
      if (key === "tiezi.api_token" && value === "") throw new Error("busy");
      write(key, value);
    });
    request.mockResolvedValue({ token: "b", openid: "B", uid: 2, ...loginFields });
    expect(await wechatLogin()).toMatchObject({ online: false, user: previous });
    expect(uni.getStorageSync(KEY.user)).toEqual(previous);
  });

  it.each([KEY.gate, KEY.profile, KEY.user])(
    "换号写入 %s 时中断，恢复期间没有可用的跨账号凭据",
    async (failureKey) => {
      const { setToken, getToken } = await import("@/services/api");
      const { wechatLogin } = await import("@/services/auth");
      setToken("a");
      const write = uni.setStorageSync;
      const remove = uni.removeStorageSync;
      const observed: string[] = [];
      const writes = vi.spyOn(uni, "setStorageSync").mockImplementation((key, value) => {
        if (key === failureKey) {
          observed.push(getToken());
          throw new Error("interrupted");
        }
        write(key, value);
      });
      const removes = vi.spyOn(uni, "removeStorageSync").mockImplementation((key) => {
        if (key === failureKey) {
          observed.push(getToken());
          throw new Error("interrupted");
        }
        remove(key);
      });
      request.mockResolvedValue({ token: "b", openid: "B", uid: 2, ...loginFields });
      expect((await wechatLogin()).online).toBe(false);
      expect(observed[0]).toBe("");
      expect(getToken()).toBe("");
      writes.mockRestore();
      removes.mockRestore();
      vi.resetModules();
      const store = await import("@/data/store");
      expect(store.getUser()?.userId).toBe("1");
      const auth = await import("@/services/auth");
      expect((await auth.wechatLogin()).online).toBe(true);
      expect(store.getUser()?.userId).toBe("2");
      expect(getToken()).toBe("b");
    },
  );

  it("登录响应到达时 A 恢复可读，切到 B 后清除 A 的展示档案", async () => {
    const read = uni.getStorageSync;
    const reads = vi.spyOn(uni, "getStorageSync").mockImplementation((key) => {
      if (key === KEY.user) throw new Error("busy");
      return read(key);
    });
    request.mockImplementationOnce(async () => {
      reads.mockRestore();
      return { token: "b", openid: "B", uid: 2, ...loginFields, profile: { ...loginFields.profile, nick: "B 的档案" } };
    }).mockResolvedValueOnce({ token: "a", openid: "A", uid: 1, ...loginFields, profile: { ...loginFields.profile, nick: "A 的档案" } });
    const { wechatLogin } = await import("@/services/auth");
    const store = await import("@/data/store");
    expect(await wechatLogin()).toMatchObject({ online: true, user: { userId: "2" } });
    expect(store.getProfile().nick).toBe("B 的档案");
    expect(await wechatLogin()).toMatchObject({ online: true, user: previous });
    expect(store.getProfile().nick).toBe("A 的档案");
  });

  it("离线回退时首次读取失败，再次读取恢复 A，禁止用游客覆盖", async () => {
    const read = uni.getStorageSync;
    let offline = false;
    let failedOnce = false;
    vi.spyOn(uni, "getStorageSync").mockImplementation((key) => {
      if (key === KEY.user && (!offline || !failedOnce)) {
        failedOnce = offline;
        throw new Error("busy");
      }
      return read(key);
    });
    request.mockImplementationOnce(async () => {
      offline = true;
      throw new Error("offline");
    });
    const { wechatLogin } = await import("@/services/auth");
    expect(await wechatLogin()).toMatchObject({ online: false, user: previous });
    expect(read(KEY.user)).toEqual(previous);
  });

  it("身份持续不可读时临时游客只用于离线会话", async () => {
    const read = uni.getStorageSync;
    vi.spyOn(uni, "getStorageSync").mockImplementation((key) => {
      if (key === KEY.user) throw new Error("busy");
      return read(key);
    });
    request.mockResolvedValueOnce({ token: "b", openid: "B", uid: 2, ...loginFields });
    const { wechatLogin } = await import("@/services/auth");
    expect(await wechatLogin()).toMatchObject({ online: false, user: { userId: expect.stringMatching(/^u-/) } });
    expect(read(KEY.user)).toEqual(previous);
  });
});
