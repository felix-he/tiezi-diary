/** 正式日记的读侧投影、回执合并和账号隔离。 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptJournalDocument, forgetJournalDocument, getCachedJournalDocument, listJournalDocuments, refreshJournalDocuments } from "@/data/journal-records";
import { currentAccount, saveUser } from "@/data/store";
import { journalText, journalVolumeKg } from "@/domain/journal-view";
import { buildHomeViewModel } from "@/pages/home/home-view";
import { buildProgressViewModel } from "@/pages/progress/progress-view";
import { buildTimelineViewModel } from "@/pages/timeline/timeline-view";
import { getToken, setToken } from "@/services/api";
import type { JournalDocument } from "@/services/journal";
import { resetUniStorage } from "../setup";

const { read, ensure } = vi.hoisted(() => ({ read: vi.fn(), ensure: vi.fn() }));
vi.mock("@/services/journal", () => ({ getJournalDocuments: read }));
vi.mock("@/services/auth", () => ({ ensureSession: ensure }));
const day = "2026-12-17";
const record: JournalDocument = {
  id: 7, userId: 17, threadId: day, revision: 1, title: "旧标题",
  markdown: "# 下班后一小时\n\n**认真**做了深蹲。\n\n- 总训练容量：200 公斤",
  photoRefs: ["01122334-5667-4889-899a-bbccddeeff00"], sourceMessageIds: ["4"],
  createdAt: "2026-12-17T12:00:00Z", updatedAt: "2026-12-17T12:00:00Z",
};
const next = { ...record, markdown: "# 恢复拉伸\n\n练完放松了一会儿。", revision: 2 };
const now = new Date(record.updatedAt);

/** 模拟相同后端 UID 切换微信账号。 */
function signIn(name: string) {
  saveUser({ userId: "17", openid: name });
  setToken("token-" + name);
}

describe("正式日记的日期和正文", () => {
  it("首页、训练册和详情从同一版 Markdown 派生内容", () => {
    const home = buildHomeViewModel({ baseline: false, entries: [record], now });
    const timeline = buildTimelineViewModel({ baseline: false, entries: [record], baselineGroups: [], now });
    expect(journalText(record).body).toContain("**认真**做了深蹲。");
    expect(home.latestEntrySummary).toMatchObject({ id: `d-${day}`, title: "下班后一小时", summary: "认真做了深蹲。" });
    expect(timeline.groups[0].entries[0]).toMatchObject({
      id: home.latestEntrySummary?.id, title: "下班后一小时", summary: "认真做了深蹲。", photoRef: record.photoRefs[0],
    });
    expect(timeline.groups[0].entries[0].todayState).toBe("today");
  });

  it("按正文重建周训练容量，修改版本后缺少数据保持未知", () => {
    expect(buildProgressViewModel({ baseline: false, entries: [record], now }).capacityVolumes).toEqual([undefined, undefined, undefined, 200]);
    expect(buildProgressViewModel({ baseline: false, entries: [next], now })).toMatchObject({
      weekCount: 1, capacityVolumes: [undefined, undefined, undefined, undefined],
    });
    expect(journalVolumeKg("计划：总训练容量 900 公斤\n> 总训练容量：1 公斤\n```\n总训练容量：2 公斤\n```")).toBeUndefined();
    expect(journalVolumeKg("总训练容量：200 公斤\n总训练容量：300 公斤")).toBeUndefined();
  });

  it("无 H1 且无 title 的旧稿用正文第一句作展示标题", () => {
    const legacy = { ...record, title: undefined as unknown as string, markdown: "今天练了划船机和坐姿高位下拉。\n\n组数记得还行。" };
    const home = buildHomeViewModel({ baseline: false, entries: [legacy], now });
    const timeline = buildTimelineViewModel({ baseline: false, entries: [legacy], baselineGroups: [], now });
    expect(journalText(legacy).title).toBe("今天练了划船机和坐姿高位下拉");
    expect(home.latestEntrySummary?.title).toBe("今天练了划船机和坐姿高位下拉");
    expect(timeline.groups[0].entries[0].title).toBe("今天练了划船机和坐姿高位下拉");
  });

  it("隐去的来源不出现在最近一篇、训练册摘录或容量统计", () => {
    const excluded = { ...record, excluded: true } as const;
    const home = buildHomeViewModel({ baseline: false, entries: [excluded], now });
    const timeline = buildTimelineViewModel({ baseline: false, entries: [excluded], baselineGroups: [], now });
    expect(home.latestEntrySummary).toMatchObject({ title: "训练日记", summary: "" });
    expect(home.latestPhotoRef).toBeUndefined();
    expect(timeline.groups[0].entries[0]).toMatchObject({ summary: "", photoRef: undefined });
    expect(buildProgressViewModel({ baseline: false, entries: [excluded], now }).capacityVolumes?.[3]).toBeUndefined();
    expect(journalText(excluded).body).toContain("**认真**做了深蹲。");
  });
});

describe("账号日记同步", () => {
  beforeEach(async () => {
    resetUniStorage();
    read.mockReset();
    ensure.mockResolvedValue({ online: true });
    signIn("A");
    read.mockResolvedValueOnce([]);
    await refreshJournalDocuments();
  });

  it("保存回执不会被迟到的旧列表覆盖，删除通过完整列表收敛", async () => {
    let finish!: (records: JournalDocument[]) => void;
    read.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce([next]);
    const pending = refreshJournalDocuments();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    acceptJournalDocument(next, currentAccount(), getToken());
    finish([record]);
    expect(await pending).toBe(true);
    expect(getCachedJournalDocument(`d-${day}`)?.revision).toBe(2);
    forgetJournalDocument(next, currentAccount(), getToken());
    expect(listJournalDocuments()).toEqual([]);
    read.mockResolvedValueOnce([]);
    expect(await refreshJournalDocuments()).toBe(true);
    expect(getCachedJournalDocument(`d-${day}`)).toBeUndefined();
  });

  it("切换账号隐藏旧快照并忽略旧令牌迟到的响应", async () => {
    acceptJournalDocument(record, currentAccount(), getToken());
    let finish!: (records: JournalDocument[]) => void;
    read.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = refreshJournalDocuments();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    signIn("B");
    expect(listJournalDocuments()).toEqual([]);
    finish([record]);
    expect(await pending).toBe(false);
    expect(listJournalDocuments()).toEqual([]);
  });
});
