/** 当前日记页的操作入口、删除说明和按钮布局回归。 */
import { readFileSync } from "node:fs";
import { compileString } from "sass";
import { describe, expect, it } from "vitest";

const buttonFile = new URL("../../src/components/diary-baseline/DiaryActionButton.vue", import.meta.url);
const diaryFile = new URL("../../src/pages/diary/index.vue", import.meta.url);
const button = readFileSync(buttonFile, "utf8");
const diary = readFileSync(diaryFile, "utf8");

/** 编译实际组件样式，间距 token 变化时也能发现回归。 */
function componentCss(source: string, file: URL): string {
  const scss = source.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1];
  if (!scss) throw new Error(`未找到组件样式 ${file.pathname}`);
  return compileString(scss, { url: file }).css;
}

const buttonCss = componentCss(button, buttonFile);
const diaryCss = componentCss(diary, diaryFile);

describe("日记详情操作区", () => {
  it("由外层分配宽度，微信原生按钮占满点击区域", () => {
    expect(button).toContain("virtualHost: true");
    expect(button).toContain('class="diary-action-slot" :style="slotStyle"');
    expect(button).toContain('flex: `${props.flexGrow} 1 0%`');
    expect(button).toContain('data-qa="`diary-action-${variant}`"');
    expect(buttonCss).toMatch(/\.diary-action-button\s*\{[^}]*\bwidth: 100%;/);
    expect(buttonCss).toMatch(/\.diary-action-button::after\s*\{[^}]*display: none;/);
    expect(buttonCss).toMatch(/\.is-ghost\s*\{[^}]*justify-content: flex-start;/);
  });

  it("正式日记保留分享和聊天主操作，将删除放在标题附近的菜单", () => {
    const row = diary.match(/<view[^>]+data-qa="diary-action-row"[^>]*>[\s\S]*?<\/view>/)?.[0];
    const buttons = row?.match(/<DiaryActionButton\b[^>]+>/g);
    expect(buttons).toHaveLength(2);
    expect(buttons?.[0]).toContain('variant="ghost"');
    expect(buttons?.[0]).toContain('icon="chat"');
    expect(buttons?.[0]).toContain('@click="returnToTalk"');
    expect(diary).toContain('day: entry.value.threadId');
    expect(buttons?.[1]).toContain('variant="accent"');
    expect(buttons?.[1]).toContain('icon="share"');
    expect(buttons?.[1]).toContain(':disabled="entry.excluded"');
    expect(buttons?.[1]).toContain('@click="openShare"');
    expect(diary).toContain('@click="openMoreMenu"');
    expect(diary).toContain("more-muted.svg");
    expect(diary).not.toContain("···");
    expect(diaryCss).toContain("more-muted.svg");
    expect(diary).toContain('itemList: ["删除日记"]');
    expect(diary).toContain("原始聊天、聊天照片和长期记忆不受影响。");
    expect(diaryCss).toMatch(/\.diary-title-row :deep\(\.diary-meta-header\)\s*\{[^}]*min-width: 0;/);
    expect(button).toContain('icon?: "chat" | "share"');
    expect(buttonCss).toContain("border-radius: 999rpx;");
    expect(buttonCss).toContain(".diary-action-button__icon.is-share");
  });

  it("操作行留白分隔、按钮同高且小屏文案不换行", () => {
    const row = diaryCss.match(/\.diary-actions\s*\{([^}]*)\}/)?.[1];
    expect(row).toContain("display: flex;");
    expect(row).toContain("width: 100%;");
    expect(row).toContain("align-items: stretch;");
    expect(row).toContain("gap: 32rpx;");
    expect(row).toContain("border-top: 2rpx solid");
    expect(row).not.toMatch(/\bheight:/);
    const hit = buttonCss.match(/\.diary-action-button\s*\{([^}]*)\}/)?.[1];
    expect(hit).toContain("box-sizing: border-box;");
    expect(hit).toContain("-webkit-appearance: none;");
    expect(hit).toContain("min-height: 84rpx;");
    expect(hit).toContain("overflow: visible;");
    expect(hit).toContain("white-space: nowrap;");
  });
});
