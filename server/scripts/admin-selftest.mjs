/**
 * 对测试后台运行桌面、窄屏和反馈流转验收。
 * 默认连接本机 8787，从环境或 server/.env 取口令；自定义 ADMIN_URL 时请设置 ADMIN_TOKEN。
 * 用户列表用于核对脱敏，有待处理反馈时会将一项标为已处理。
 * 在 server/ 执行 node scripts/admin-selftest.mjs，截图保存在系统临时目录。
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { chromium } from "playwright";
import { withBrowserQaProfile } from "../../scripts/browser-qa-profile.mjs";

const pages = [
  { id: "overview", label: "概览", ready: "#trend-canvas" },
  { id: "feedback", label: "反馈", ready: "[data-fb='all']" },
  { id: "users", label: "用户", ready: ".tbl-users" },
  { id: "plans", label: "档位", ready: "#plan-limits-save" },
  { id: "entries", label: "日记", ready: "#ent-date" },
  { id: "ai", label: "AI", title: "AI 调用", ready: ".card .label:text-is('写成日记次数')" },
  { id: "wx", label: "小程序", ready: "#wx-trend-canvas" },
];

async function checkNavigation(page, size, shots) {
  const links = page.locator("#nav a");
  assert.deepEqual(await links.allTextContents(), pages.map(({ label }) => label));
  for (const item of pages) {
    const link = links.filter({ hasText: new RegExp(`^${item.label}$`) });
    const box = await link.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width &&
      box.y + box.height <= viewport.height, `${size} ${item.label} 导航超出视口`);
  }
  for (const item of pages) {
    const link = page.locator(`#nav a[data-page="${item.id}"]`);
    await link.click();
    await page.locator(item.ready).first().waitFor();
    assert.equal(new URL(page.url()).hash, "#/" + item.id);
    assert.equal(await page.locator("#page-title").textContent(), item.title ?? item.label);
    assert.equal(await page.locator("#nav a.active").getAttribute("data-page"), item.id);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= (size === "desktop" ? 8 : 24), `${size} ${item.label} 横向溢出 ${overflow}px`);
    await page.screenshot({ path: path.join(shots, `${size}-${item.id}.png`), fullPage: true });
  }
  console.log(`PASS ${size} 七个导航入口、页面内容与布局`);
}

async function checkFeedback(page) {
  await page.locator("[data-page='feedback']").click();
  await page.locator("[data-fb='pending']").click();
  await page.locator("[data-fb='pending'].on").waitFor();
  if (await page.getByText("暂无反馈", { exact: true }).isVisible()) {
    console.log("SKIP 无待处理反馈，跳过流转");
    return;
  }
  const pending = page.locator("[data-done]").first();
  await pending.waitFor();
  const id = await pending.getAttribute("data-done");
  const [updated] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === "/api/admin/feedback/" + id && r.request().method() === "PATCH"),
    pending.click(),
  ]);
  assert.equal(updated.status(), 200);
  // 目标行消失且待处理筛选已完成重绘，才算筛选结果生效。
  await page.waitForFunction((id) => document.querySelector("[data-fb='pending'].on") &&
    !document.querySelector(`[data-done="${id}"]`), id);
  await page.reload();
  await page.locator("[data-fb='pending'].on").waitFor();
  await page.locator("[data-fb='done']").click();
  await page.locator(`[data-reopen="${id}"]`).waitFor();
  console.log("PASS 反馈已处理，刷新后仍可按原 ID 查到");
}

async function main() {
  const localOrigin = "http://127.0.0.1:8787";
  const origin = new URL(process.env.ADMIN_URL || localOrigin).origin;
  let token = process.env.ADMIN_TOKEN?.trim();
  if (!token && origin === localOrigin) {
    const envPath = fileURLToPath(new URL("../.env", import.meta.url));
    token = dotenv.config({ path: envPath, processEnv: {} }).parsed?.ADMIN_TOKEN?.trim();
  }
  if (!token) throw new Error("请设置该服务的 ADMIN_TOKEN");
  const shots = await mkdtemp(path.join(os.tmpdir(), "tiezi-admin-shots-"));
  console.log(`截图目录 ${shots}`);
  await withBrowserQaProfile(async ({ profilePath }) => {
    const context = await chromium.launchPersistentContext(profilePath, {
      channel: process.env.CHROME_PATH ? undefined : "chrome",
      executablePath: process.env.CHROME_PATH,
      headless: true,
      viewport: { width: 1280, height: 800 },
      serviceWorkers: "block",
    });
    try {
      await context.route("**/*", (route) => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      const page = context.pages()[0] ?? await context.newPage();
      page.setDefaultTimeout(10000);
      await page.goto(origin + "/admin");
      await page.locator("#login-view").waitFor();
      assert.ok(await page.locator("#shell").isHidden());
      await page.screenshot({ path: path.join(shots, "login.png") });
      for (const value of ["", "invalid-test-token-" + token.length]) {
        await page.locator("#token-input").fill(value);
        const [denied] = await Promise.all([
          page.waitForResponse((r) => new URL(r.url()).pathname === "/api/admin/login"),
          page.locator("#login-btn").click(),
        ]);
        assert.equal(denied.status(), 401);
        await page.locator("#login-error").waitFor();
        assert.match(await page.locator("#login-error").textContent(), /不正确/);
        assert.ok(await page.locator("#shell").isHidden());
      }
      await page.locator("#token-input").fill(token);
      await page.locator("#login-btn").click();
      await page.locator("#trend-canvas").waitFor();
      assert.ok(await page.locator("#login-view").isHidden());
      assert.equal(await page.locator(".card .value").count(), 5);
      const chartDays = () => page.evaluate(() => window.Chart?.getChart("trend-canvas")?.data.labels.length);
      assert.equal(await chartDays(), 7);
      await page.locator("[data-range='30']").click();
      await page.locator("[data-range='30'].on").waitFor();
      assert.equal(await chartDays(), 30);
      console.log("PASS 登录、五张指标卡及 7/30 天图表");
      await checkNavigation(page, "desktop", shots);
      await page.locator("[data-page='users']").click();
      await page.locator(".tbl-users .mono").first().waitFor();
      const ids = await page.locator(".tbl-users .mono").allTextContents();
      assert.ok(ids.length && ids.every((id) => /^(?:.{4}\*{4}.{4}|\*{4})$/.test(id)));
      console.log("PASS 用户微信标识脱敏");
      await checkFeedback(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await checkNavigation(page, "mobile", shots);
      await page.locator("#logout-btn").click();
      await page.locator("#login-view").waitFor();
      assert.ok(await page.locator("#shell").isHidden());
      console.log("PASS 退出登录");
    } finally {
      await context.close();
    }
  }, { prefix: "admin-selftest" });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
