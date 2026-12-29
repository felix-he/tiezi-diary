/** 日记列表、详情，以及反馈列表、详情抽屉与处理备注。 */
import { asItems, dash, esc, fmtTime, pct } from "./format.js";
import { bindPager, emptyPanel, loadList, openDrawer, pagerHtml, rethrowIfAbort, setPageOffset, subtabsHtml, toast } from "./ui.js";

/** 去掉标题、列表、引用、强调等 Markdown 标记，得到可读纯文本。 */
export function plainText(markdown) {
  return String(markdown ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\x60\x60\x60[^\n]*\n?/g, "")
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*(?:>\s?)+/, "")
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
        .replace(/^\s*(?:[-*_]\s*){3,}$/, "")
        .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*$/, "")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/\x60([^\x60]+)\x60/g, "$1")
        .replace(/(\*\*|__)(.+?)\1/g, "$2")
        .replace(/(^|[^\w*])\*([^*\n]+)\*(?![\w*])/g, "$1$2")
        .replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/g, "$1$2")
        .replace(/~~(.+?)~~/g, "$1")
        .replace(/\s*\|\s*/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function inlineMd(text) {
  return esc(text)
    .replace(/\x60([^\x60]+)\x60/g, "<code>$1</code>")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "<strong>$2</strong>")
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>");
}

/** 详情页把 Markdown 渲染成可读排版；先转义再加标签，正文里的 HTML 不会执行。 */
export function renderMarkdown(markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").replace(/\x60\x60\x60[^\n]*\n?/g, "").split("\n");
  const out = [];
  let list = null;
  const closeList = () => {
    if (list) out.push("</" + list + ">");
    list = null;
  };
  for (const line of lines) {
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      closeList();
      const level = Math.min(6, heading[1].length + 2);
      out.push("<h" + level + ">" + inlineMd(heading[2]) + "</h" + level + ">");
      continue;
    }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      closeList();
      out.push("<hr />");
      continue;
    }
    const bullet = /^\s*[-*+]\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || ordered) {
      const kind = bullet ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        out.push("<" + kind + ">");
        list = kind;
      }
      out.push("<li>" + inlineMd((bullet || ordered)[1]) + "</li>");
      continue;
    }
    closeList();
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      out.push("<blockquote>" + inlineMd(quote[1]) + "</blockquote>");
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*$/.test(line)) continue;
      const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => inlineMd(c.trim()));
      out.push("<p>" + cells.join(" · ") + "</p>");
      continue;
    }
    out.push("<p>" + inlineMd(line.trim()) + "</p>");
  }
  closeList();
  return out.join("") || '<p class="muted">无正文</p>';
}

/** 日期筛选改为文本输入后，接受 2026-12-29、2026/12/29、2026年12月29日，返回 YYYY-MM-DD；空串表示不筛；非法返回 null。 */
export function normalizeDateInput(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return m[1] + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

const OFF_FB = "tiezi_fb_off";
const OFF_ENTRIES = "tiezi_entries_off";
const ENT_DATE = "tiezi_entries_date";
const ENT_Q = "tiezi_entries_q";

function journalTabs(onFeedback) {
  return subtabsHtml([
    { href: "#/entries", label: "日记", on: !onFeedback },
    { href: "#/feedback", label: "反馈", on: onFeedback },
  ]);
}

function fbStatusLabel(status) {
  if (status === "processing") return "处理中";
  if (status === "done") return "已解决";
  return "待处理";
}

function fbStatusPill(status) {
  if (status === "done") return '<span class="pill ok">已解决</span>';
  if (status === "processing") return '<span class="pill warn">处理中</span>';
  return '<span class="pill">待处理</span>';
}

/** 反馈列表。旧状态 done 显示为已解决。 */
export async function renderFeedback({ content, api, reload, onError }) {
  const status = sessionStorage.getItem("tiezi_fb") || "all";
  const { data, offset } = await loadList(api, "/feedback", OFF_FB, { status });
  const items = asItems(data);
  const rows = items
    .map(
      (it) => `
      <tr>
        <td class="nowrap">${esc(fmtTime(it.createdAt))}</td>
        <td>${esc(it.nick)}<div class="mono">${esc(it.openidMasked)}</div>${
          it.userId != null ? `<div class="mono">#${esc(it.userId)}</div>` : ""
        }</td>
        <td>${esc(it.typeLabel || it.type || "—")}</td>
        <td class="fb-body">${esc(it.content)}</td>
        <td>${esc(it.contact || "—")}</td>
        <td>${fbStatusPill(it.status)}</td>
        <td class="row-actions">
          <button class="btn sm btn-action" type="button" data-fb-open="${esc(it.id)}">查看</button>
        </td>
      </tr>`
    )
    .join("");
  const chips = [
    ["all", "全部"],
    ["pending", "待处理"],
    ["processing", "处理中"],
    ["done", "已解决"],
  ];
  content.innerHTML = `
    ${journalTabs(true)}
    <div class="toolbar">
      ${chips
        .map(
          ([s, label]) =>
            `<button class="chip ${status === s ? "on" : ""}" data-fb="${s}" data-fb-status="${s}" type="button">${label}</button>`
        )
        .join("")}
    </div>
    <section class="panel">
      ${
        items.length
          ? `<div class="table-wrap"><table class="tbl tbl-fb"><colgroup>
              <col class="c-time" /><col class="c-user" /><col class="c-type" /><col class="c-body" />
              <col class="c-contact" /><col class="c-status" /><col class="c-act" />
            </colgroup>
            <thead><tr><th>时间</th><th>用户</th><th>类型</th><th>内容</th><th>联系</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>${rows}</tbody></table></div>`
          : emptyPanel("暂无反馈")
      }
      ${pagerHtml(data.total || 0, offset, OFF_FB)}
    </section>
    <section id="feedback-detail" hidden>
      <textarea id="feedback-note" hidden></textarea>
    </section>
  `;
  content.querySelectorAll("[data-fb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem("tiezi_fb", btn.getAttribute("data-fb") || "all");
      setPageOffset(OFF_FB, 0);
      reload();
    });
  });
  content.querySelectorAll("[data-fb-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-fb-open");
      const fallback = items.find((it) => String(it.id) === String(id));
      void openFeedbackDetail(api, reload, onError, id, fallback);
    });
  });
  bindPager(content, reload);
}

async function openFeedbackDetail(api, reload, onError, id, fallback) {
  let item = fallback || {};
  try {
    const data = await api(`/feedback/${id}`);
    item = data.item || data;
  } catch (error) {
    rethrowIfAbort(error);
    if (!fallback) {
      toast("反馈详情暂时打不开", false);
      return;
    }
  }
  const status = item.status || "pending";
  document.getElementById("feedback-detail")?.removeAttribute("id");
  document.getElementById("feedback-note")?.removeAttribute("id");
  const root = openDrawer(`
    <div id="feedback-detail">
      <div class="toolbar trial-panel-head">
        <h3>反馈详情</h3>
        <button type="button" class="btn sm btn-action" data-drawer-close>关闭</button>
      </div>
      <p class="muted">${esc(item.nick || "铁子")}${userNo(item.userId)} · ${esc(fmtTime(item.createdAt))} · ${esc(item.typeLabel || item.type || "")}</p>
      <p class="fb-body">${esc(item.content || "")}</p>
      <p class="muted">联系：${esc(item.contact || "—")}</p>
      <div class="toolbar">
        ${["pending", "processing", "done"]
          .map(
            (s) =>
              `<button class="chip ${status === s ? "on" : ""}" type="button" data-fb-status="${s}" data-fb-set="${s}">${fbStatusLabel(s)}</button>`
          )
          .join("")}
      </div>
      <label class="field"><span>处理备注</span>
        <textarea id="feedback-note" class="note-input" rows="4" maxlength="200">${esc(item.note || "")}</textarea>
      </label>
      <button type="button" class="btn sm accent" id="feedback-save">保存处理结果</button>
    </div>
  `);
  let nextStatus = status;
  root.querySelectorAll("[data-fb-set]").forEach((btn) => {
    btn.addEventListener("click", () => {
      nextStatus = btn.getAttribute("data-fb-set") || "pending";
      root.querySelectorAll("[data-fb-set]").forEach((b) => b.classList.toggle("on", b === btn));
    });
  });
  root.querySelector("#feedback-save")?.addEventListener("click", async () => {
    const note = root.querySelector("#feedback-note")?.value ?? "";
    try {
      await api(`/feedback/${id}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus, note }) });
      toast("反馈已更新");
      root.remove();
      reload();
    } catch (e) {
      toast(e.message || "保存失败", false);
    }
  });
}

/** 日记列表。搜索仍可用昵称，同时把输入传给 q。 */
export async function renderEntries({ content, api, reload }) {
  const dateQ = sessionStorage.getItem(ENT_DATE) || "";
  const textQ = sessionStorage.getItem(ENT_Q) || "";
  const filters = {};
  if (dateQ) filters.date = dateQ;
  if (textQ) filters.q = textQ;
  const { data, offset } = await loadList(api, "/entries", OFF_ENTRIES, filters);
  const items = asItems(data);
  const rows = items
    .map(
      (it) => `<tr data-entry="${esc(it.id)}" class="row-link">
        <td class="nowrap">${esc(it.date)}</td>
        <td>${esc(it.nick)}<div class="mono">${esc(it.openidMasked)}</div>${
          it.userId != null ? `<div class="mono">#${esc(it.userId)}</div>` : ""
        }</td>
        <td>${esc(it.title || "—")}</td>
        <td class="num">${esc(dash(it.photoCount))}</td>
        <td class="fb-body entry-preview">${esc(plainText(it.bodyPreview) || "—")}</td>
        <td class="num">${esc(dash(it.revision))}</td>
        <td class="nowrap">${esc(fmtTime(it.createdAt))}</td>
        <td class="row-actions"><a class="btn sm btn-action" href="#/entries/${esc(it.id)}">查看</a></td>
      </tr>`
    )
    .join("");
  const cards = data.cards || {};
  content.innerHTML = `
    ${journalTabs(false)}
    <div class="toolbar">
      <label class="field inline"><span>日期</span>
        <input id="ent-date" class="date-text" type="text" inputmode="numeric" autocomplete="off" placeholder="年-月-日，如 2026-12-29" aria-label="日期，格式年-月-日" value="${esc(dateQ)}" /></label>
      <label class="field inline"><span>昵称或编号</span>
        <input id="ent-q" type="search" placeholder="昵称或用户编号" value="${esc(textQ)}" /></label>
      <button class="btn sm btn-action" id="ent-filter" type="button">筛选</button>
      <button class="btn sm btn-action" id="ent-clear" type="button">清空</button>
      <span id="ent-date-error" class="error inline-error" role="alert" hidden></span>
    </div>
    <section class="cards">
      <article class="card"><div class="label">总数</div><div class="value">${esc(dash(cards.total ?? data.total ?? 0))}</div></article>
      <article class="card"><div class="label">今日</div><div class="value">${esc(dash(cards.today ?? 0))}</div></article>
      <article class="card"><div class="label">近 7 天</div><div class="value">${esc(dash(cards.new7 ?? 0))}</div></article>
      <article class="card"><div class="label">有图占比</div><div class="value">${pct(cards.photoRate)}</div></article>
    </section>
    <section class="panel">
      ${
        items.length
          ? `<div class="table-wrap"><table class="tbl tbl-entries">
            <thead><tr><th>日期</th><th>用户</th><th>标题</th><th class="num">照片</th><th>正文摘要</th><th class="num">版本</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>${rows}</tbody></table></div>`
          : emptyPanel("暂无日记")
      }
      ${pagerHtml(data.total || 0, offset, OFF_ENTRIES)}
    </section>
  `;
  content.querySelectorAll("tr.row-link").forEach((tr) => {
    tr.addEventListener("click", (e) => {
      if (e.target.closest("a,button")) return;
      const id = tr.getAttribute("data-entry");
      if (id) location.hash = `#/entries/${id}`;
    });
  });
  const applyEntryFilter = () => {
    const dateInput = document.getElementById("ent-date");
    const errEl = document.getElementById("ent-date-error");
    const normalized = normalizeDateInput(dateInput?.value || "");
    if (normalized === null) {
      if (errEl) {
        errEl.hidden = false;
        errEl.textContent = "日期请按「年-月-日」填写，例如 2026-12-29";
      }
      dateInput?.focus();
      return;
    }
    if (errEl) errEl.hidden = true;
    sessionStorage.setItem(ENT_DATE, normalized);
    sessionStorage.setItem(ENT_Q, document.getElementById("ent-q")?.value.trim() || "");
    setPageOffset(OFF_ENTRIES, 0);
    reload();
  };
  document.getElementById("ent-filter")?.addEventListener("click", applyEntryFilter);
  for (const id of ["ent-date", "ent-q"]) {
    document.getElementById(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") applyEntryFilter();
    });
  }
  document.getElementById("ent-clear")?.addEventListener("click", () => {
    sessionStorage.removeItem(ENT_DATE);
    sessionStorage.removeItem(ENT_Q);
    setPageOffset(OFF_ENTRIES, 0);
    reload();
  });
  bindPager(content, reload);
}

/** 用户编号写成「用户编号 #2」，方便和用户管理页核对是谁。 */
function userNo(userId) {
  return userId == null || userId === "" ? "" : ` · 用户编号 #${esc(userId)}`;
}

/** 展示当前 Markdown，并按后台会话读取私有照片。 */
export async function renderEntryDetail({ content, api, id }) {
  const data = await api(`/entries/${id}`);
  const photos = (data.photoRefs || [])
    .map((ref) => `<li><button class="btn sm btn-action" type="button" data-media="${esc(ref)}">查看照片</button></li>`)
    .join("");
  content.innerHTML = `
    ${journalTabs(false)}
    <div class="toolbar">
      <a class="btn sm btn-action" href="#/entries">← 返回列表</a>
    </div>
    <section class="panel detail">
      <header><h3>${esc(data.title || "日记")}</h3>
        <p class="muted detail-meta">${esc(data.nick || "铁子")}${userNo(data.userId)}${
          data.openidMasked ? ` · ${esc(data.openidMasked)}` : ""
        } · ${esc(data.date)} · 第 ${esc(data.revision)} 版</p></header>
      <div class="detail-block"><h4>正文</h4><div class="md-body">${renderMarkdown(data.markdown)}</div></div>
      <div class="detail-block"><h4>照片</h4>${photos ? `<ul class="detail-list">${photos}</ul>` : "<p class=\"muted\">无</p>"}</div>
    </section>
  `;
  content.querySelectorAll("[data-media]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const blob = await api(`/entries/${id}/media/${encodeURIComponent(button.dataset.media)}`, { binary: true });
        const url = URL.createObjectURL(blob);
        const image = document.createElement("img");
        image.alt = "日记照片";
        image.style.maxWidth = "100%";
        image.onload = image.onerror = () => URL.revokeObjectURL(url);
        image.src = url;
        button.replaceWith(image);
      } catch {
        button.disabled = false;
        button.textContent = "照片读取失败，重试";
      }
    });
  });
}
