/** 管理后台入口：登录、哈希路由、请求取消与页面装配。 */
import { destroyChart } from "./charts.js";
import { esc } from "./format.js";
import { renderEntries, renderEntryDetail, renderFeedback } from "./journals.js";
import { renderAi, renderAiCost, renderBackup, renderPlanLimits } from "./ops.js";
import { renderOverview, renderWx } from "./overview.js";
import { renderTrialPacks } from "./trial-packs.js";
import { bindConfirmModal, closePageOverlays } from "./ui.js";
import { renderUsers } from "./users.js";

const TOKEN_KEY = "tiezi_admin_token";

const PAGES = {
  overview: ["总览", "用户、体验包、成本和待处理事项", renderOverview, "overview"],
  wx: ["微信统计", "访问人数第二天更新；暂时拿不到时这里是空的", renderWx, "overview"],
  users: ["用户管理", "查找用户、换档、发放体验包", renderUsers, "users"],
  trialPacks: ["体验包运营", "默认规则、活动模板和已发放记录", renderTrialPacks, "trial-packs"],
  entries: ["日记与反馈", "查看已保存的日记和照片", renderEntries, "journals"],
  feedback: ["日记与反馈", "处理用户反馈", renderFeedback, "journals"],
  entryDetail: ["日记详情", "只能看，不能改", renderEntryDetail, "journals"],
  cost: ["AI成本与备份", "按天或按用户看模型费用", renderAiCost, "ops"],
  ai: ["AI成本与备份", "超时算进失败；内容没发出去的不算", renderAi, "ops"],
  backup: ["AI成本与备份", "查看备份文件，必要时立刻备份", renderBackup, "ops"],
  limits: ["AI成本与备份", "日常与勤练的每日上限", renderPlanLimits, "ops"],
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
  closePageOverlays();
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

function parseHash() {
  const raw = String(location.hash || "").replace(/^#\/?/, "");
  const cut = raw.indexOf("?");
  const path = (cut >= 0 ? raw.slice(0, cut) : raw).replace(/\/$/, "");
  const params = new URLSearchParams(cut >= 0 ? raw.slice(cut + 1) : "");
  return { path, params };
}

/** 旧哈希与新菜单互相映射，保证原书签仍能打开对应页。 */
function resolvePage(path) {
  const id = Number(/^entries\/(\d+)$/.exec(path)?.[1]);
  if (id) return { key: "entryDetail", id };
  if (path === "wx" || path === "overview/wx") return { key: "wx" };
  if (path === "users") return { key: "users" };
  if (path === "trial-packs" || path === "plans") return { key: "trialPacks" };
  if (path === "feedback" || path === "journals/feedback") return { key: "feedback" };
  if (path === "entries" || path === "journals" || path === "journals/entries") return { key: "entries" };
  if (path === "ai" || path === "ops/ai") return { key: "ai" };
  if (path === "ops/backup") return { key: "backup" };
  if (path === "ops/limits" || path === "plan-limits") return { key: "limits" };
  if (path === "ops" || path === "ops/cost") return { key: "cost" };
  return { key: "overview" };
}

function applyHashFilters(key, params) {
  const q = params.get("q");
  const status = params.get("status");
  const entitlement = params.get("entitlement");
  if (key === "users") {
    if (q != null) sessionStorage.setItem("tiezi_users_q", q);
    if (entitlement) sessionStorage.setItem("tiezi_users_ent", entitlement);
  }
  if (key === "trialPacks") {
    if (q != null) sessionStorage.setItem("tiezi_pack_q", q);
    if (status) sessionStorage.setItem("tiezi_pack_status", status);
    if (params.get("templateId")) sessionStorage.setItem("tiezi_pack_tpl", params.get("templateId"));
  }
  if (key === "feedback" && status) sessionStorage.setItem("tiezi_fb", status);
}

function route() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return showLogin();
  const signal = beginNavigation();
  const { path, params } = parseHash();
  const resolved = resolvePage(path);
  applyHashFilters(resolved.key, params);
  const [title, sub, render, navPage] = PAGES[resolved.key] || PAGES.overview;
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
  render({ content, id: resolved.id, api, reload, onError }).catch(onError);
}

bindConfirmModal();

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
