/** 后台通用交互：Toast、确认框、分页、抽屉与数字读取。 */

import { esc } from "./format.js";

export const PAGE_SIZE = 20;

/** 登录失效或切页取消时把错误交回上层，避免被当成业务失败。 */
export function rethrowIfAbort(error) {
  if (error == null || error?.name === "AbortError") {
    throw error ?? new DOMException("aborted", "AbortError");
  }
}

/** 右上角提示。成功或失败各停几秒。 */
export function toast(message, ok = true) {
  const root = document.getElementById("toast-root") || document.getElementById("toast");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${ok ? "ok" : "bad"}`;
  el.textContent = String(message || (ok ? "已完成" : "操作失败"));
  root.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

let confirmBound = false;
let confirmResolve;

/** 绑定确认框按钮。可重复调用。 */
export function bindConfirmModal() {
  if (confirmBound) return;
  const modal = document.getElementById("confirm-modal");
  const okBtn = document.getElementById("confirm-ok");
  const cancelBtn = document.getElementById("confirm-cancel");
  if (!modal || !okBtn || !cancelBtn) return;
  confirmBound = true;
  const finish = (value) => {
    modal.hidden = true;
    const resolve = confirmResolve;
    confirmResolve = undefined;
    resolve?.(value);
  };
  okBtn.addEventListener("click", () => finish(true));
  cancelBtn.addEventListener("click", () => finish(false));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) finish(false);
  });
  if (typeof document.addEventListener === "function") {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !modal.hidden) finish(false);
    });
  }
}

/** 危险操作用自定义确认框，不用 window.confirm。 */
export function confirmAction({ title, message, okLabel } = {}) {
  bindConfirmModal();
  const modal = document.getElementById("confirm-modal");
  if (!modal) return Promise.resolve(false);
  const titleEl = document.getElementById("confirm-title");
  const msgEl = document.getElementById("confirm-message");
  const okBtn = document.getElementById("confirm-ok");
  if (titleEl) titleEl.textContent = title || "请确认";
  if (msgEl) msgEl.textContent = message || "";
  if (okBtn) okBtn.textContent = okLabel || "确定";
  modal.hidden = false;
  return new Promise((resolve) => {
    confirmResolve = resolve;
  });
}

export function pageOffset(key) {
  return Math.max(0, Number(sessionStorage.getItem(key)) || 0);
}

export function setPageOffset(key, n) {
  sessionStorage.setItem(key, String(Math.max(0, Number(n) || 0)));
}

/** 筛选后页码越界时回退到第一页再取一次。 */
export async function loadList(api, path, key, filters = {}) {
  const offset = pageOffset(key);
  const query = new URLSearchParams({ ...filters, limit: String(PAGE_SIZE), offset: String(offset) });
  const data = await api(`${path}?${query}`);
  if (offset === 0 || data.items?.length || data.packs?.length) return { data, offset };
  setPageOffset(key, 0);
  if (!data.total) return { data, offset: 0 };
  return loadList(api, path, key, filters);
}

export function pagerHtml(total, offset, key) {
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + PAGE_SIZE, total);
  const prev = Math.max(0, offset - PAGE_SIZE);
  const next = offset + PAGE_SIZE;
  const label = total ? `第 ${start}–${end} 条，共 ${total} 条` : "共 0 条";
  return `<nav class="pager" aria-label="分页">
    <span class="muted">${label}</span>
    <button class="btn sm ghost" type="button" data-off-key="${esc(key)}" data-off="${prev}" ${offset <= 0 ? "disabled" : ""}>上一页</button>
    <button class="btn sm ghost" type="button" data-off-key="${esc(key)}" data-off="${next}" ${next >= total ? "disabled" : ""}>下一页</button>
  </nav>`;
}

export function bindPager(content, reload) {
  content.querySelectorAll(".pager [data-off]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.hasAttribute("disabled")) return;
      setPageOffset(btn.getAttribute("data-off-key") || "", btn.getAttribute("data-off"));
      reload();
    });
  });
}

/** 切页时关掉抽屉和业务弹层，确认框除外。 */
export function closePageOverlays() {
  if (typeof document.querySelectorAll !== "function") return;
  document.querySelectorAll("[data-overlay]").forEach((el) => el.remove?.());
}

/** 右侧抽屉。点遮罩或关闭按钮收起。 */
export function openDrawer(html, extraClass = "") {
  closePageOverlays();
  const root = document.createElement("div");
  root.className = "drawer-root";
  root.dataset.overlay = "1";
  const cardClass = extraClass ? `drawer-card ${extraClass}` : "drawer-card";
  root.innerHTML = `<aside class="${cardClass}" role="dialog">${html}</aside>`;
  document.body.appendChild(root);
  root.addEventListener("click", (e) => {
    if (e.target === root || e.target.closest("[data-drawer-close]")) root.remove();
  });
  return root;
}

/** 居中弹层，用于发放和编辑。 */
export function openModal(html) {
  closePageOverlays();
  const root = document.createElement("div");
  root.className = "modal-root";
  root.dataset.overlay = "1";
  root.innerHTML = `<div class="modal-card modal-wide" role="dialog">${html}</div>`;
  document.body.appendChild(root);
  root.addEventListener("click", (e) => {
    if (e.target === root || e.target.closest("[data-modal-close]")) root.remove();
  });
  return root;
}

export function readNum(root, id) {
  const el = typeof root === "string" ? document.getElementById(root) : root?.querySelector?.(`#${id}`) || document.getElementById(id);
  return el ? String(el.value ?? "").trim() : "";
}

export function emptyPanel(text, actionHtml = "") {
  return `<div class="empty"><p>${esc(text)}</p>${actionHtml}</div>`;
}

export function errorPanel(text) {
  return `<div class="panel empty">加载失败：${esc(text || "未知错误")}</div>`;
}

export function subtabsHtml(items) {
  return `<div class="toolbar subtabs">${items
    .map((it) => {
      const extra = it.id ? ` id="${esc(it.id)}"` : "";
      const page = it.page ? ` data-page="${esc(it.page)}"` : "";
      return `<a class="chip ${it.on ? "on" : ""}" href="${esc(it.href)}"${extra}${page}>${esc(it.label)}</a>`;
    })
    .join("")}</div>`;
}
