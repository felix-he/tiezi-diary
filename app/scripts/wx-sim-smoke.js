/**
 * 连上已用 CLI `auto --auto-port 9420` 打开的微信开发者工具，
 * 订阅 console/exception，截一张模拟器图。不断开 IDE。
 *
 * 前置：工具「设置 → 安全设置」已开服务端口；先：
 *   cli.bat --port 27586 auto --project <dist/dev/mp-weixin> --auto-port 9420
 *
 * Windows 上 automator.launch() 直接 spawn cli.bat 会失败，必须 cmd 调 CLI 再 connect。
 */
const fs = require("fs");
const path = require("path");
const automator = require("miniprogram-automator");

function findCliBat() {
  const root = "C:\\Program Files (x86)\\Tencent";
  if (!fs.existsSync(root)) return null;
  for (const name of fs.readdirSync(root)) {
    const p = path.join(root, name, "cli.bat");
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function summarize(val, depth = 0) {
  if (val == null) return val;
  if (typeof val !== "object") return val;
  if (depth > 2) return "[…]";
  if (Array.isArray(val)) return val.slice(0, 8).map((x) => summarize(x, depth + 1));
  const out = {};
  for (const k of Object.keys(val).slice(0, 24)) out[k] = summarize(val[k], depth + 1);
  return out;
}

(async () => {
  const cliPath = findCliBat();
  const projectPath = path.resolve(__dirname, "../dist/dev/mp-weixin");
  const shotPath = path.join(require("os").tmpdir(), "tiezi-wx-sim.png");
  const logs = [];
  const exceptions = [];

  console.log("cliPath", cliPath);
  console.log("projectPath", projectPath);

  // Windows 上 automator.launch 直接 spawn cli.bat 会失败；先由 CLI `auto` 打开，再 connect。
  const miniProgram = await automator.connect({
    wsEndpoint: "ws://127.0.0.1:9420",
  });

  miniProgram.on("console", (msg) => {
    const row = { type: msg.type, args: msg.args };
    logs.push(row);
    console.log("[console]", msg.type, JSON.stringify(msg.args));
  });
  miniProgram.on("exception", (e) => {
    exceptions.push(e);
    console.log("[exception]", JSON.stringify(e));
  });

  await miniProgram.checkVersion();
  const sys = await miniProgram.systemInfo();
  console.log("system", sys.platform, sys.version, sys.SDKVersion, sys.windowWidth, sys.windowHeight);

  let page = await miniProgram.currentPage();
  console.log("current", page && page.path, page && page.query);
  if (!page || !String(page.path).includes("pages/home")) {
    try {
      await miniProgram.switchTab("/pages/home/index");
    } catch (e) {
      console.log("switchTab failed, reLaunch", e && e.message);
      await miniProgram.reLaunch("/pages/home/index");
    }
    page = await miniProgram.currentPage();
    console.log("navigated", page && page.path);
  }

  await page.waitFor(800);
  const data = await page.data();
  console.log("page.data", JSON.stringify(summarize(data)));

  const titleEl = await page.$(".gate-title");
  if (titleEl) {
    console.log("gate-title text:", await titleEl.text());
    console.log("gate-title size:", JSON.stringify(await titleEl.size()));
  } else {
    console.log("gate-title: not found");
  }

  const btn = (await page.$(".gate-actions .btn")) || (await page.$(".btn.is-glow"));
  if (btn) {
    const size = await btn.size();
    const text = await btn.text();
    console.log("auth-btn text:", text);
    console.log("auth-btn size:", JSON.stringify(size));
    console.log("auth-btn wxml:", (await btn.outerWxml()).slice(0, 400));
  } else {
    console.log("auth-btn: not found (maybe already past gate)");
  }

  try {
    await miniProgram.screenshot({ path: shotPath });
    console.log("screenshot", shotPath);
  } catch (e) {
    console.log("screenshot failed", e && e.message);
  }

  console.log("consoleCount", logs.length, "exceptionCount", exceptions.length);
  miniProgram.disconnect();
})().catch((err) => {
  console.error("SMOKE_FAIL", err && err.stack ? err.stack : err);
  process.exit(1);
});
