/**
 * 在微信开发者工具中验证当前路由、页面控件和开发样例。
 * 在 app/ 先运行 npm run dev:mp-weixin，开启工具服务端口，再运行 npm run smoke:mp-weixin。
 * WX_PROJECT 可指定开发包目录，WX_CLI 指定 CLI，WX_AUTO_PORT 默认 9420。
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const automator = require("miniprogram-automator");

const TALK = "/pages/diary/talk";
const TALK_CONTROLS = [
  "[data-qa=page-talk]", "[data-qa=talk-composer]", "[data-qa=talk-add-photo]",
  "[data-qa=talk-input]", "[data-qa=talk-send]",
];
const SHARE_CONTROLS = ["[data-qa=page-share]", ".card-stage", ".save-button", ".share-button"];

const ROUTES = [
  { id: "home-normal", path: "/pages/home/index?baseline=1", required: ["[data-qa=page-home]", ".recent-title", "[data-qa=home-talk-entry]"] },
  { id: "home-empty", path: "/pages/home/index?state=empty", qa: "[data-qa=home-state-empty]", text: "跟我聊一聊" },
  { id: "home-loading", path: "/pages/home/index?state=loading", qa: "[data-qa=home-state-banner]", text: "正在翻开今天这一页" },
  { id: "home-error", path: "/pages/home/index?state=error", qa: "[data-qa=home-state-banner]", text: "今天这一页暂时没翻开" },

  { id: "talk-normal", path: `${TALK}?from=home`, required: TALK_CONTROLS, qa: ".back-copy", text: "今天" },

  { id: "diary-normal", path: "/pages/diary/index?baseline=1&from=home", required: ["[data-qa=page-diary]", ".diary-body"] },
  { id: "diary-missing", path: "/pages/diary/index", qa: "[data-qa=diary-state-empty]", text: "没找到这一页" },

  { id: "timeline-normal", path: "/pages/timeline/index?baseline=1", required: ["[data-qa=page-timeline]", "[data-qa=timeline-capture-cta]"], qa: ".archive-copy", text: "更早的一页" },
  { id: "timeline-empty", path: "/pages/timeline/index?state=empty", qa: "[data-qa=timeline-state-empty]", text: "册底还空着" },
  { id: "timeline-loading", path: "/pages/timeline/index?state=loading", required: ["[data-qa=timeline-state-loading]"] },
  { id: "timeline-error", path: "/pages/timeline/index?state=error", qa: "[data-qa=timeline-state-error]", text: "训练册暂时没翻开" },

  { id: "share-letter-normal", path: "/pages/share/index?baseline=1&template=letter", required: SHARE_CONTROLS, qa: ".template-tab.active", text: "暖纸信笺" },
  { id: "share-file-normal", path: "/pages/share/index?baseline=1&template=file", required: SHARE_CONTROLS, qa: ".template-tab.active", text: "档案卡" },
  { id: "share-empty", path: "/pages/share/index?state=empty", qa: "[data-qa=share-state-banner]", text: "这一页还差一张照片" },
  { id: "share-loading", path: "/pages/share/index?state=loading", required: ["[data-qa=share-state-loading]"] },
  { id: "share-error", path: "/pages/share/index?state=error", qa: "[data-qa=share-state-banner]", text: "这张卡没画好" },

  { id: "progress-normal", path: "/pages/progress/index?baseline=1", required: ["[data-qa=page-progress]", ".metric-card", ".pen-chip.active"] },
  { id: "progress-empty", path: "/pages/progress/index?state=empty", qa: "[data-qa=progress-state-empty]", text: "还没有可画的起伏" },
  { id: "progress-loading", path: "/pages/progress/index?state=loading", required: ["[data-qa=progress-state-loading]"] },
  { id: "progress-error", path: "/pages/progress/index?state=error", qa: "[data-qa=progress-state-banner]", text: "进步这页暂时没算出来" },

  { id: "about", path: "/pages/about/index", qa: ".name", text: "铁子日记" },
  { id: "feedback", path: "/pages/feedback/index", required: [".area", ".contact", ".dock"] },
  { id: "terms", path: "/pages/legal/index?kind=terms", qa: ".body", text: "用户协议" },
  { id: "privacy", path: "/pages/legal/index?kind=privacy", qa: ".body", text: "隐私" },
];

function findCliBat() {
  if (process.env.WX_CLI && fs.existsSync(process.env.WX_CLI)) {
    return process.env.WX_CLI;
  }
  const roots = [
    "D:\\Program Files (x86)\\Tencent",
    "C:\\Program Files (x86)\\Tencent",
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root)) {
      const candidate = path.join(root, name, "cli.bat");
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function runCliAuto(cliPath, projectPath, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "cmd",
      ["/c", cliPath, "auto", "--project", projectPath, "--auto-port", String(port)],
      { stdio: "inherit", windowsHide: true },
    );
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`cli auto exited ${code}`));
    });
  });
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

/** 页面跳转和会话初始化均为异步，等待目标内容出现，超时报告最后一次具体失败。 */
async function checkRoute(miniProgram, spec) {
  const expected = spec.target ?? spec.path.split("?")[0];
  const selectors = [...(spec.required ?? [])];
  if (spec.qa) selectors.push(spec.qa);
  if (!selectors.length) throw new Error(`missing assertion for ${spec.id}`);

  await miniProgram.reLaunch(spec.path);
  const deadline = Date.now() + 6000;
  while (true) {
    try {
      const page = await miniProgram.currentPage();
      if (`/${page?.path}` !== expected) {
        throw new Error(`expected ${expected}, got ${page?.path ?? "no page"}`);
      }
      for (const selector of selectors) {
        const element = await page.$(selector);
        if (!element) throw new Error(`missing ${selector} on ${expected}`);
        if (selector === spec.qa && !(await element.text()).includes(spec.text)) {
          throw new Error(`expected "${spec.text}" on ${selector}`);
        }
      }
      return `${expected} ${selectors.join(", ")}`;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await sleep(200);
    }
  }
}

(async () => {
  const port = Number(process.env.WX_AUTO_PORT || "9420");
  const projectPath = process.env.WX_PROJECT
    ? path.resolve(process.env.WX_PROJECT)
    : path.resolve(__dirname, "../dist/dev/mp-weixin");
  const cliPath = findCliBat();
  const exceptions = [];
  const results = [];
  let miniProgram;

  console.log("projectPath", projectPath);
  console.log("cliPath", cliPath);
  console.log("autoPort", port);

  if (!fs.existsSync(path.join(projectPath, "app.json"))) {
    throw new Error(`未找到开发包 ${projectPath}，请在 app/ 运行 npm run dev:mp-weixin`);
  }

  const forceAuto =
    process.env.WX_SMOKE_AUTO === "1" || process.env.WX_SMOKE_AUTO === "true";

  async function connectOrAuto() {
    if (!forceAuto) {
      try {
        return await automator.connect({ wsEndpoint: `ws://127.0.0.1:${port}` });
      } catch (connectErr) {
        if (!cliPath) throw connectErr;
      }
    }
    if (!cliPath) {
      throw new Error("WeChat CLI not found");
    }
    await runCliAuto(cliPath, projectPath, port);
    await sleep(4000);
    return automator.connect({ wsEndpoint: `ws://127.0.0.1:${port}` });
  }

  try {
    miniProgram = await connectOrAuto();
  } catch (err) {
    console.error("SMOKE_SKIPPED", err && err.message ? err.message : err);
    process.exit(2);
  }

  if (forceAuto) {
    console.log("opened project via cli auto:", projectPath);
  }

  miniProgram.on("exception", (e) => {
    exceptions.push(e);
    console.log("[exception]", JSON.stringify(e));
  });

  let failed = false;
  for (const spec of ROUTES) {
    const row = { id: spec.id, path: spec.path, ok: false, hit: "", error: "" };
    try {
      row.hit = await checkRoute(miniProgram, spec);
      row.ok = true;
      console.log("OK", spec.id, row.hit);
    } catch (e) {
      failed = true;
      row.error = e && e.message ? e.message : String(e);
      console.log("FAIL", spec.id, row.error);
    }
    results.push(row);
  }

  if (exceptions.length > 0) {
    failed = true;
    console.log("FAIL exceptions", exceptions.length);
  }

  await miniProgram.disconnect();

  console.log(JSON.stringify({ results, exceptionCount: exceptions.length }, null, 2));
  if (failed) {
    console.error("SMOKE_FAIL");
    process.exit(1);
  }
  console.log("SMOKE_PASS");
})().catch((err) => {
  console.error("SMOKE_FAIL", err && err.stack ? err.stack : err);
  process.exit(1);
});
