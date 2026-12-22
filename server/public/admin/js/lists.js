import { esc, pct } from "./format.js";
import { mountUsersPlanUi, userPlanCellHtml } from "./plans.js";

const PAGE_SIZE = 20;
const OFF_FB = "tiezi_fb_off";
const OFF_USERS = "tiezi_users_off";
const OFF_ENTRIES = "tiezi_entries_off";
const ENT_DATE = "tiezi_entries_date";
const ENT_Q = "tiezi_entries_q";

function pageOffset(key) {
  return Math.max(0, Number(sessionStorage.getItem(key)) || 0);
}

function setPageOffset(key, n) {
  sessionStorage.setItem(key, String(Math.max(0, Number(n) || 0)));
}

/** 筛选结果或记录数量变化时，越界的旧页码只回退一次。 */
async function loadList(api, path, key, filters = {}) {
  const offset = pageOffset(key);
  const query = new URLSearchParams({ ...filters, limit: String(PAGE_SIZE), offset: String(offset) });
  const data = await api(`${path}?${query}`);
  if (offset === 0 || data.items?.length) return { data, offset };
  setPageOffset(key, 0);
  if (!data.total) return { data, offset: 0 };
  return loadList(api, path, key, filters);
}

function pagerHtml(total, offset, key) {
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

function bindPager(content, reload) {
  content.querySelectorAll(".pager [data-off]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.hasAttribute("disabled")) return;
      setPageOffset(btn.getAttribute("data-off-key") || "", btn.getAttribute("data-off"));
      reload();
    });
  });
}

export async function renderFeedback({ content, api, reload, onError }) {
  const status = sessionStorage.getItem("tiezi_fb") || "all";
  const { data, offset } = await loadList(api, "/feedback", OFF_FB, { status });
  const rows = (data.items || [])
    .map(
      (it) => `
      <tr>
        <td class="nowrap">${esc(it.createdAt).replace("T", " ").slice(0, 16)}</td>
        <td>${esc(it.nick)}<div class="mono">${esc(it.openidMasked)}</div></td>
        <td>${esc(it.typeLabel)}</td>
        <td class="fb-body">${esc(it.content)}</td>
        <td>${esc(it.contact || "—")}</td>
        <td>${it.status === "done" ? '<span class="pill ok">已处理</span>' : '<span class="pill warn">待处理</span>'}</td>
        <td class="row-actions">
          ${
            it.status === "pending"
              ? `<button class="btn sm accent" data-done="${it.id}" type="button">标为已处理</button>`
              : `<button class="btn sm ghost" data-reopen="${it.id}" type="button">重开</button>`
          }
        </td>
      </tr>`
    )
    .join("");
  content.innerHTML = `
    <div class="toolbar">
      ${["all", "pending", "done"]
        .map((s) => {
          const label = s === "all" ? "全部" : s === "pending" ? "待处理" : "已处理";
          return `<button class="chip ${status === s ? "on" : ""}" data-fb="${s}" type="button">${label}</button>`;
        })
        .join("")}
    </div>
    <section class="panel">
      ${
        data.items?.length
          ? `<table class="tbl tbl-fb"><colgroup>
              <col class="c-time" /><col class="c-user" /><col class="c-type" /><col class="c-body" />
              <col class="c-contact" /><col class="c-status" /><col class="c-act" />
            </colgroup>
            <thead><tr><th>时间</th><th>用户</th><th>类型</th><th>内容</th><th>联系</th><th>状态</th><th></th></tr></thead>
            <tbody>${rows}</tbody></table>`
          : `<div class="empty">暂无反馈</div>`
      }
      ${pagerHtml(data.total || 0, offset, OFF_FB)}
    </section>
  `;
  content.querySelectorAll("[data-fb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem("tiezi_fb", btn.getAttribute("data-fb") || "all");
      setPageOffset(OFF_FB, 0);
      reload();
    });
  });
  content.querySelectorAll("[data-done], [data-reopen]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const { done, reopen } = btn.dataset;
      api(`/feedback/${done || reopen}`, {
        method: "PATCH",
        body: JSON.stringify({ status: done ? "done" : "pending" }),
      }).then(reload, onError);
    });
  });
  bindPager(content, reload);
}

export async function renderUsers({ content, api, reload }) {
  const { data, offset } = await loadList(api, "/users", OFF_USERS);
  const rows = (data.items || [])
    .map(
      (it) => `<tr>
        <td>${esc(it.nick)}</td>
        <td class="mono">${esc(it.openidMasked)}</td>
        <td class="num">${esc(it.entryCount)}</td>
        <td class="nowrap">${esc(it.lastEntryDate || "—")}</td>
        <td>${esc(it.penStyle || "温柔搭子")}</td>
        <td>${it.onboarded ? '<span class="pill ok">是</span>' : '<span class="pill">否</span>'}</td>
        ${userPlanCellHtml(it)}
        <td class="nowrap">${esc(it.lastLoginAt).replace("T", " ").slice(0, 16)}</td>
      </tr>`
    )
    .join("");
  content.innerHTML = `
    <section class="cards">
      <article class="card"><div class="label">总用户</div><div class="value">${esc(data.cards.total)}</div></article>
      <article class="card"><div class="label">近 7 天新增</div><div class="value">${esc(data.cards.new7)}</div></article>
      <article class="card"><div class="label">近 30 天活跃</div><div class="value">${esc(data.cards.active30)}</div><div class="hint">有日记的用户</div></article>
      <article class="card"><div class="label">日常</div><div class="value">${esc(data.cards.daily ?? "—")}</div></article>
      <article class="card"><div class="label">勤练</div><div class="value">${esc(data.cards.train ?? "—")}</div></article>
      <article class="card"><div class="label">自用</div><div class="value">${esc(data.cards.own ?? "—")}</div></article>
    </section>
    <section class="panel">
      ${
        data.items?.length
          ? `<table class="tbl tbl-users"><colgroup>
              <col class="c-nick" /><col class="c-oid" /><col class="c-n" /><col class="c-date" /><col class="c-style" />
              <col class="c-onb" /><col class="c-plan" /><col class="c-login" />
            </colgroup>
            <thead><tr><th>昵称</th><th>微信标识</th><th class="num">日记</th><th>最近训练日</th><th>代笔风格</th><th>引导</th><th>档位</th><th>最近登录</th></tr></thead>
            <tbody>${rows}</tbody></table>`
          : `<div class="empty">暂无用户</div>`
      }
      ${pagerHtml(data.total || 0, offset, OFF_USERS)}
    </section>
  `;
  bindPager(content, reload);
  mountUsersPlanUi(content, api);
}

export async function renderEntries({ content, api, reload }) {
  const dateQ = sessionStorage.getItem(ENT_DATE) || "";
  const textQ = sessionStorage.getItem(ENT_Q) || "";
  const filters = {};
  if (dateQ) filters.date = dateQ;
  if (textQ) filters.q = textQ;
  const { data, offset } = await loadList(api, "/entries", OFF_ENTRIES, filters);
  const rows = (data.items || [])
    .map(
      (it) => `<tr data-entry="${it.id}" class="row-link">
        <td class="nowrap">${esc(it.date)}</td>
        <td>${esc(it.nick)}<div class="mono">${esc(it.openidMasked)}</div></td>
        <td>${esc(it.title || "—")}</td>
        <td class="num">${esc(it.photoCount)}</td>
        <td class="fb-body">${esc(it.bodyPreview || "—")}</td>
        <td class="num">${esc(it.revision)}</td>
        <td class="nowrap">${esc(it.createdAt).replace("T", " ").slice(0, 16)}</td>
      </tr>`
    )
    .join("");
  const cards = data.cards || {};
  content.innerHTML = `
    <div class="toolbar">
      <label class="field inline"><span>日期</span>
        <input id="ent-date" type="date" value="${esc(dateQ)}" /></label>
      <label class="field inline"><span>昵称</span>
        <input id="ent-q" type="search" placeholder="昵称里的字" value="${esc(textQ)}" /></label>
      <button class="btn sm ghost" id="ent-filter" type="button">筛选</button>
      <button class="btn sm ghost" id="ent-clear" type="button">清空</button>
    </div>
    <section class="cards">
      <article class="card"><div class="label">总数</div><div class="value">${esc(cards.total ?? data.total ?? 0)}</div></article>
      <article class="card"><div class="label">今日</div><div class="value">${esc(cards.today ?? 0)}</div></article>
      <article class="card"><div class="label">近 7 天</div><div class="value">${esc(cards.new7 ?? 0)}</div></article>
      <article class="card"><div class="label">有图占比</div><div class="value">${pct(cards.photoRate)}</div></article>
    </section>
    <section class="panel">
      ${
        data.items?.length
          ? `<table class="tbl tbl-entries"><colgroup>
              <col class="c-date" /><col class="c-user" /><col class="c-move" />
              <col class="c-n" /><col class="c-body" /><col class="c-status" /><col class="c-time" />
            </colgroup>
            <thead><tr><th>日期</th><th>用户</th><th>标题</th><th class="num">照片</th><th>正文摘要</th><th>版本</th><th>创建时间</th></tr></thead>
            <tbody>${rows}</tbody></table>`
          : `<div class="empty">暂无日记</div>`
      }
      ${pagerHtml(data.total || 0, offset, OFF_ENTRIES)}
    </section>
  `;
  content.querySelectorAll("tr.row-link").forEach((tr) => {
    tr.addEventListener("click", () => {
      const id = tr.getAttribute("data-entry");
      if (id) location.hash = `#/entries/${id}`;
    });
  });
  document.getElementById("ent-filter")?.addEventListener("click", () => {
    sessionStorage.setItem(ENT_DATE, document.getElementById("ent-date")?.value || "");
    sessionStorage.setItem(ENT_Q, document.getElementById("ent-q")?.value.trim() || "");
    setPageOffset(OFF_ENTRIES, 0);
    reload();
  });
  document.getElementById("ent-clear")?.addEventListener("click", () => {
    sessionStorage.removeItem(ENT_DATE);
    sessionStorage.removeItem(ENT_Q);
    setPageOffset(OFF_ENTRIES, 0);
    reload();
  });
  bindPager(content, reload);
}

/** 展示当前 Markdown，并按后台会话读取私有照片。 */
export async function renderEntryDetail({ content, api, id }) {
  const data = await api(`/entries/${id}`);
  const photos = (data.photoRefs || []).map((ref) =>
    `<li><button class="btn sm ghost" type="button" data-media="${esc(ref)}">查看照片</button></li>`
  ).join("");
  content.innerHTML = `
    <div class="toolbar">
      <a class="btn sm ghost" href="#/entries">← 返回列表</a>
    </div>
    <section class="panel detail">
      <header><h3>${esc(data.title || "日记")}</h3>
        <p class="muted">${esc(data.nick)} · ${esc(data.date)} · 第 ${esc(data.revision)} 版</p></header>
      <div class="detail-block"><h4>正文</h4><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(data.markdown)}</p></div>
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
