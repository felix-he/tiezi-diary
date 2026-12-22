import { destroyChart } from "./charts.js";
import { esc } from "./format.js";
import { renderEntries, renderEntryDetail, renderFeedback, renderUsers } from "./lists.js";
import { renderPlans } from "./plans.js";
import { renderAi, renderOverview, renderWx } from "./reports.js";

const TOKEN_KEY = "tiezi_admin_token";
const PAGES = {
  overview: ["概览", "微信访问人数第二天更新；日记按日期汇总", renderOverview],
  feedback: ["反馈", "标成已处理后会留下，刷新还在", renderFeedback],
  users: ["用户", "微信标识已打码；活跃指近 30 天写过日记", renderUsers],
  plans: ["档位", "改日常和勤练的每天能看几张、保存后还能重写几次。", renderPlans],
  entries: ["日记", "查看已保存的日记和照片", renderEntries],
  ai: ["AI 调用", "超时算进失败；内容没发出去的不算", renderAi],
  wx: ["小程序", "微信访问数据第二天更新；暂时拿不到时这里是空的", renderWx],
  entryDetail: ["日记详情", "只能看，不能改", renderEntryDetail],
};

const loginView = document.getElementById("login-view");
const shell = document.getElementById("shell");
const content = document.getElementById("content");
const pageTitle = document.getElementById("page-title");
const pageSub = document.getElementById("page-sub");
const tokenInput = document.getElementById("token-input");
const loginError = document.getElementById("login-error");

let active;

/** 登录、切页和原页刷新都结束上一轮请求，防止迟到的响应覆盖页面或清除新口令。 */
function beginNavigation() {
  active?.abort();
  destroyChart();
  active = new AbortController();
  return active.signal;
}

function showLogin(message = "") {
  beginNavigation();
  sessionStorage.removeItem(TOKEN_KEY);
  shell.hidden = true;
  content.innerHTML = "";
  loginView.hidden = false;
  loginError.hidden = !message;
  loginError.textContent = message;
}

async function request(signal, token, path, options = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  if (options.body) headers["Content-Type"] = "application/json";
  const res = await fetch(`/api/admin${path}`, { ...options, headers, signal });
  signal.throwIfAborted();
  if (res.status === 401) {
    showLogin("未授权，请重新输入 token");
    throw signal.reason;
  }
  if (res.ok && options.binary) {
    const blob = await res.blob();
    signal.throwIfAborted();
    return blob;
  }
  const text = await res.text();
  signal.throwIfAborted();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`http ${res.status}，响应格式错误`);
  }
  if (!res.ok) throw new Error(body.message || `http ${res.status}`);
  return body;
}

function route() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return showLogin();
  const signal = beginNavigation();
  const path = location.hash.replace(/^#\/?/, "").split("?")[0].replace(/\/$/, "");
  const id = Number(/^entries\/(\d+)$/.exec(path)?.[1]);
  const page = path.split("/")[0];
  const navPage = page !== "entryDetail" && Object.hasOwn(PAGES, page) ? page : "overview";
  const [title, sub, render] = PAGES[id ? "entryDetail" : navPage];
  document.querySelectorAll("#nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.page === navPage);
  });
  pageTitle.textContent = title;
  pageSub.textContent = sub;
  loginView.hidden = true;
  shell.hidden = false;
  content.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div>`;
  const api = (path, options) => request(signal, token, path, options);
  const reload = () => {
    if (!signal.aborted) route();
  };
  const onError = (error) => {
    if (!signal.aborted) content.innerHTML = `<div class="panel empty">加载失败：${esc(error.message || error)}</div>`;
  };
  render({ content, id, api, reload, onError }).catch(onError);
}

document.getElementById("login-btn").addEventListener("click", async () => {
  const value = tokenInput.value.trim();
  const signal = beginNavigation();
  loginError.hidden = true;
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: value }),
      signal,
    });
    if (signal.aborted) return;
    if (res.status === 503) return showLogin("服务器还没设置管理口令");
    if (!res.ok) return showLogin("口令不正确");
    sessionStorage.setItem(TOKEN_KEY, value);
    tokenInput.value = "";
    if (location.hash === "#/overview") route();
    else location.hash = "#/overview";
  } catch {
    if (!signal.aborted) showLogin("无法连接服务器");
  }
});

tokenInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("login-btn").click();
});

document.getElementById("logout-btn").addEventListener("click", () => showLogin());
window.addEventListener("hashchange", route);
route();
