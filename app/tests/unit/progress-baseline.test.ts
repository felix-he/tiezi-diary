import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import type { PenStyle } from "@/contracts";
import { E14_PROGRESS_VM, USER_UI_01_FIXTURE } from "@/fixtures";
import { buildProgressViewModel } from "@/pages/progress/progress-view";

const profileSource = readFileSync(
  resolve(process.cwd(), "src/pages/progress/index.vue"),
  "utf8",
);

describe("USER-UI-01 progress baseline", () => {
  it("freezes the source progress metrics and chart geometry", () => {
    expect(USER_UI_01_FIXTURE.progressVM).toBe(E14_PROGRESS_VM);
    expect(Object.isFrozen(E14_PROGRESS_VM)).toBe(true);
    expect({
      caption: E14_PROGRESS_VM.caption,
      title: E14_PROGRESS_VM.title,
      seal: E14_PROGRESS_VM.seal,
      weekCount: E14_PROGRESS_VM.weekCount,
      streakDays: E14_PROGRESS_VM.streakDays,
      weeklyHeights: E14_PROGRESS_VM.weeklyBars.map((bar) => bar.heightSourcePx),
      capacityHeights: E14_PROGRESS_VM.capacityBars.map((bar) => bar.heightSourcePx),
      capacityLabels: E14_PROGRESS_VM.capacityBars.map((bar) => bar.label),
    }).toEqual({
      caption: "我的 · 进步",
      title: "慢慢变强",
      seal: "轻 统 计",
      weekCount: 2,
      streakDays: 14,
      weeklyHeights: [6, 26, 6, 35, 6, 6, 6],
      capacityHeights: [19, 29, 38, 55],
      capacityLabels: ["四周前", "三周前", "两周前", "本周"],
    });
    expect(E14_PROGRESS_VM.capacityBars.at(-1)?.active).toBe(true);
  });

  it("keeps all three pen styles and frozen sample notes", () => {
    const expected: Record<PenStyle, [string, string]> = {
      gentle: ["温柔搭子", "抖就对了。站住的那一下，力气就长在身上了。"],
      sharp: ["毒舌教练", "抖成这样还想加重？行，明天先让它抖够本。"],
      quiet: ["安静记录", "第 14 练 · 60 公斤 × 5 组 × 5 次 · 腿在抖，站住了。"],
    };

    expect(E14_PROGRESS_VM.penStyles.map((style) => [style.id, style.label, style.note]))
      .toEqual([
        ["gentle", ...expected.gentle],
        ["sharp", ...expected.sharp],
        ["quiet", ...expected.quiet],
      ]);
    expect(E14_PROGRESS_VM.defaultPenStyle).toBe("gentle");
  });

  it("builds progress from view model; baseline still serves E14", () => {
    expect(profileSource).toContain("buildProgressViewModel");
    expect(profileSource).toContain("isBaselineQuery");
    expect(profileSource).not.toContain('import { E14_PROGRESS_VM } from "@/fixtures";');
    expect(profileSource).toContain("progress.penStyles");
    expect(profileSource).toContain("progress.weeklyBars");
    expect(profileSource).toContain("progress.capacityBars");
    expect(profileSource).toContain("app-tab-bar current=\"progress\"");
    expect(
      buildProgressViewModel({
        baseline: true,
        entries: [],
      }),
    ).toBe(E14_PROGRESS_VM);
  });

  it("does not carry the legacy navy or gradient profile styling", () => {
    expect(profileSource).not.toContain("#2a3b5c");
    expect(profileSource).not.toContain("#334C6E");
    expect(profileSource).not.toContain("linear-gradient");
  });
});

