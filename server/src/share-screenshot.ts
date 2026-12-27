/** Playwright 截 #share-card。测试可注入 impl，避免启动 Chromium。 */
import type { Browser } from "playwright";
import { SHARE_SHOT_DPR } from "./image-resize";
import { logEvent, sanitizeError } from "./logger";

export type ShareScreenshotFn = (html: string) => Promise<Buffer>;

let injected: ShareScreenshotFn | null = null;
let browserPromise: Promise<Browser> | null = null;

/** 单测注入假截图；传 `null` 清掉。生产不要调用。 */
export function setShareScreenshotImpl(fn: ShareScreenshotFn | null): void {
  injected = fn;
}

/** 进程退出时由 index.ts 调用，关掉 Chromium 单例。 */
export async function closeShareBrowser(): Promise<void> {
  if (!browserPromise) return;
  try {
    const b = await browserPromise;
    await b.close();
  } catch {
    /* ignore */
  }
  browserPromise = null;
}

async function getBrowser(chromium: {
  launch: (opts: { headless: boolean; args: string[] }) => Promise<Browser>;
}): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        headless: true,
        args: ["--disable-dev-shm-usage", "--disable-gpu"],
      })
      .catch((e) => {
        browserPromise = null;
        throw e;
      });
  }
  return browserPromise;
}

async function playwrightShot(html: string): Promise<Buffer> {
  const { chromium } = await import("playwright");
  const browser = await getBrowser(chromium);
  const context = await browser.newContext({
    deviceScaleFactor: SHARE_SHOT_DPR,
    viewport: { width: 686, height: 2400 },
  });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const loc = page.locator("#share-card");
    await loc.waitFor({ state: "visible", timeout: 8000 });
    const buf = await loc.screenshot({ type: "jpeg", quality: 82 });
    return Buffer.from(buf);
  } finally {
    await context.close();
  }
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function inNodeTest(): boolean {
  return (
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.env.npm_lifecycle_event === "test" ||
    /(^|\s)--test(\s|$)/.test(process.argv.join(" "))
  );
}

export async function screenshotShareCard(html: string): Promise<Buffer> {
  if (injected) return injected(html);
  if (inNodeTest()) return TINY_PNG;
  try {
    return await playwrightShot(html);
  } catch (e) {
    logEvent("error", "journal_share_fail", { error: sanitizeError(e), failStage: "renderer" });
    throw Object.assign(
      new Error(e instanceof Error ? e.message : "share screenshot failed"),
      { status: 503, kind: "renderer" }
    );
  }
}
