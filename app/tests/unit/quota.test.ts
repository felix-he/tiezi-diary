import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canSendPhotos,
  photoLimitUserMessage,
  photoQuotaLine,
  photoRemainingKnown,
  refreshPlanUsage,
} from "@/domain/quota";
import { fetchPlanUsage, type PlanUsageState } from "@/services/plan-usage";

vi.mock("@/services/plan-usage", () => ({ fetchPlanUsage: vi.fn() }));
vi.mock("@/data/store", () => ({ currentAccount: () => account }));
let account: string;

function usage(remaining: number | null): PlanUsageState {
  return {
    plan: "daily",
    expiresAt: null,
    photos: { limit: remaining == null ? null : 9, used: remaining == null ? 0 : 9 - remaining, remaining },
    body: { saveUsed: false, rewriteLimit: 5, rewriteUsed: 0, rewriteRemaining: 5 },
  };
}

async function refreshPhotos(remaining: number | null) {
  vi.mocked(fetchPlanUsage).mockResolvedValueOnce(usage(remaining));
  await refreshPlanUsage();
}

describe("聊天照片额度", () => {
  beforeEach(() => {
    account = "A";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T15:59:59Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("切换账号后刷新失败，新账号可以发送，旧额度提示消失", async () => {
    await refreshPhotos(0);
    account = "B";
    expect(photoQuotaLine()).toBe("");
    vi.mocked(fetchPlanUsage).mockResolvedValueOnce(null);
    await refreshPlanUsage();
    expect(canSendPhotos(1)).toBe(true);
    expect(photoLimitUserMessage()).toBe("");
  });

  it("上海时间零点后丢弃昨天的缓存和迟到响应", async () => {
    await refreshPhotos(0);
    const request = refreshPhotos(1);
    vi.setSystemTime(new Date("2026-12-17T16:00:00Z"));
    expect(canSendPhotos(3)).toBe(true);
    await request;
    expect(photoRemainingKnown()).toBeNull();
  });

  it.each(["A", "B"])("先发后到的请求不能覆盖账号 %s 的最新额度", async (current) => {
    let finish!: (state: PlanUsageState) => void;
    vi.mocked(fetchPlanUsage).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const request = refreshPlanUsage();
    account = current;
    await refreshPhotos(3);
    finish(usage(0));
    await request;
    expect(photoRemainingKnown()).toBe(3);
  });

  it("已用完时提示限额，刷新失败时保留最近一次结果", async () => {
    await refreshPhotos(0);
    vi.mocked(fetchPlanUsage).mockResolvedValueOnce(null);
    await refreshPlanUsage();
    expect(photoRemainingKnown()).toBe(0);
    expect(canSendPhotos(1)).toBe(false);
    expect(photoLimitUserMessage()).toContain("9 张");
    expect(photoQuotaLine()).toBe("今天看满");
  });

  it("按本轮实际照片数判断是否超过剩余额度", async () => {
    await refreshPhotos(2);
    expect(canSendPhotos(2)).toBe(true);
    expect(canSendPhotos(3)).toBe(false);
    expect(photoQuotaLine()).toBe("还能看 2 张");
  });

  it("不限张数时允许发送且隐藏限额提示", async () => {
    await refreshPhotos(null);
    expect(canSendPhotos(3)).toBe(true);
    expect(photoRemainingKnown()).toBeNull();
    expect(photoLimitUserMessage()).toBe("");
    expect(photoQuotaLine()).toBe("");
  });
});
