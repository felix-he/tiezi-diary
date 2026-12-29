/** 总览卡片、告警、趋势，以及微信统计子页。 */
import { hasDauData, renderTrend, renderWxTrend } from "./charts.js";
import { alertCount, alertItems, dash, esc, fmtTime, pct, yuanNumber, yuanText } from "./format.js";
import { emptyPanel, subtabsHtml } from "./ui.js";

function bindRange(content, key, reload) {
  content.querySelectorAll("[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem(key, btn.getAttribute("data-range") || "7");
      reload();
    });
  });
}

function card(label, value, hint = "") {
  return `<article class="card"><div class="label">${esc(label)}</div><div class="value">${esc(dash(value))}</div>${
    hint ? `<div class="hint">${esc(hint)}</div>` : ""
  }</article>`;
}

function yuanCard(label, value) {
  if (value == null || value === "") return card(label, "—");
  return card(label, yuanText(value));
}

function overviewTabs(onWx) {
  return subtabsHtml([
    { href: "#/overview", label: "经营总览", on: !onWx },
    { href: "#/wx", label: "微信统计", on: onWx, page: "wx" },
  ]);
}

function jumpAlert(kind, item) {
  const userId = item?.userId || item?.id;
  if (kind === "highCost") {
    if (userId) {
      sessionStorage.setItem("tiezi_users_q", String(userId));
      location.hash = "#/users";
      return;
    }
    location.hash = "#/ops";
    return;
  }
  sessionStorage.setItem("tiezi_pack_status", kind === "exhausted" ? "exhausted" : "active");
  sessionStorage.setItem("tiezi_pack_expiring", kind === "expiring" ? "1" : "");
  if (userId) sessionStorage.setItem("tiezi_pack_q", String(userId));
  location.hash = "#/trial-packs";
}

function alertBlock(title, kind, raw, emptyText) {
  const items = alertItems(raw);
  const count = alertCount(raw);
  const rows = items
    .slice(0, 8)
    .map((it, i) => {
      const nick = it.nick || it.nickname || "用户";
      const uid = it.userId || it.user_id || "";
      const extra =
        kind === "highCost"
          ? it.aiCostYuan ?? it.costYuan ?? it.cost ?? ""
          : fmtTime(it.expiresAt || it.entitlementExpiresAt);
      const shown =
        kind === "highCost" && extra !== "" && Number.isFinite(Number(extra))
          ? yuanNumber(extra)
          : extra;
      return `<button class="alert-row" type="button" data-alert="${esc(kind)}" data-alert-i="${i}">
        <span>${esc(nick)}${uid ? ` · ${esc(uid)}` : ""}</span>
        <span class="muted">${esc(shown === "—" ? "" : shown)}</span>
      </button>`;
    })
    .join("");
  return `<section class="panel alert-panel">
    <div class="toolbar trial-panel-head">
      <h3 class="panel-title">${esc(title)} <span class="pill ${count ? "warn" : ""}">${esc(count)}</span></h3>
      <button class="btn sm ghost" type="button" data-alert-all="${esc(kind)}">查看全部</button>
    </div>
    ${rows || `<p class="muted">${esc(emptyText)}</p>`}
  </section>`;
}

/** 经营总览。缺新字段时卡片显示破折号，不中断趋势图。 */
export async function renderOverview({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_range") === "30" ? 30 : 7;
  const data = await api(`/overview?range=${range}`);
  const cards = data.cards || {};
  const trend = data.trend || {};
  const alerts = data.alerts || {};
  const dau = cards.dau;
  const dauNote =
    dau && dau.value != null
      ? `<p class="muted overview-wx-note">昨日微信访问 ${esc(dau.value)} 人（${esc(dau.date || "")}），详见 <a href="#/wx">微信统计</a></p>`
      : "";
  content.innerHTML = `
    ${overviewTabs(false)}
    <div class="toolbar">
      <button class="chip ${range === 7 ? "on" : ""}" data-range="7" type="button">近 7 天</button>
      <button class="chip ${range === 30 ? "on" : ""}" data-range="30" type="button">近 30 天</button>
    </div>
    <section class="cards">
      ${card("总用户", cards.userCount ?? cards.totalUsers)}
      ${card("活跃用户", cards.activeUsers)}
      ${card("生效中体验包", cards.activeTrialPacks)}
      ${card("勤练/付费权益", cards.paidEntitlements)}
      ${yuanCard("近 7 天 AI 成本", cards.aiCost7dYuan)}
      ${yuanCard("近 30 天 AI 成本", cards.aiCost30dYuan)}
      ${card("待处理反馈", cards.pendingFeedback)}
    </section>
    ${dauNote}
    <section class="alert-grid">
      ${alertBlock("即将到期（3天内）", "expiring", alerts.expiringPacks, "近 3 天没有即将到期的体验包")}
      ${alertBlock("已用尽", "exhausted", alerts.exhaustedPacks, "没有已用尽的体验包")}
      ${alertBlock("高消耗", "highCost", alerts.highCost, "没有高消耗用户")}
    </section>
    <section class="panel">
      <div class="toolbar trial-panel-head chart-head">
        <h3 class="panel-title">趋势</h3>
        ${hasDauData(trend) ? "" : `<span class="muted">暂无日活数据（没有微信访问统计），图中只显示训练页</span>`}
      </div>
      <div class="chart-wrap"><canvas id="trend-canvas"></canvas></div>
    </section>
  `;
  bindRange(content, "tiezi_range", reload);
  content.querySelectorAll("[data-alert-all]").forEach((btn) => {
    btn.addEventListener("click", () => jumpAlert(btn.getAttribute("data-alert-all")));
  });
  content.querySelectorAll("[data-alert]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.getAttribute("data-alert");
      const list = alertItems(
        kind === "expiring" ? alerts.expiringPacks : kind === "exhausted" ? alerts.exhaustedPacks : alerts.highCost
      );
      jumpAlert(kind, list[Number(btn.getAttribute("data-alert-i"))]);
    });
  });
  renderTrend(document.getElementById("trend-canvas"), trend);
}

function fmtNum(v) {
  if (v == null || v === "") return "暂无";
  return esc(v);
}

function wxUnusable(data) {
  if (!data || data.degraded || data.unconfigured || data.configured === false) {
    const y = data?.yesterday || {};
    const hasNum = [y.visitUv, y.visitUvNew, y.sessionCnt, y.visitPv].some((v) => v != null);
    return !hasNum;
  }
  return false;
}

/** 微信统计。未配置或降级时给中文空状态，不抛错、不打控制台。 */
export async function renderWx({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_wx_range") === "30" ? 30 : 7;
  let data;
  try {
    data = await api(`/wx?range=${range}`);
  } catch (error) {
    if (error == null || error?.name === "AbortError") throw error ?? new DOMException("aborted", "AbortError");
    data = { degraded: true };
  }
  if (wxUnusable(data)) {
    const reason = data.emptyReason || "微信统计暂时拿不到。后台可能还没配微信数据，或微信接口暂时不可用。其他页面不受影响。";
    content.innerHTML = `
      ${overviewTabs(true)}
      <section class="panel">
        <div class="empty empty-state">
          <h3 class="empty-title">暂无微信统计</h3>
          <p>${esc(reason)}</p>
        </div>
      </section>
    `;
    return;
  }
  const y = data.yesterday || {};
  content.innerHTML = `
    ${overviewTabs(true)}
    <div class="toolbar">
      <button class="chip ${range === 7 ? "on" : ""}" data-range="7" type="button">近 7 天</button>
      <button class="chip ${range === 30 ? "on" : ""}" data-range="30" type="button">近 30 天</button>
      ${data.degraded ? `<span class="muted">部分数据暂无</span>` : ""}
      <span class="muted">外链需扫码登录后，到「平台数据」查看</span>
      <a href="https://mp.weixin.qq.com/" target="_blank" rel="noopener">微信公众平台</a>
      <a href="https://wedata.weixin.qq.com/" target="_blank" rel="noopener">We 分析</a>
    </div>
    <section class="cards">
      <article class="card"><div class="label">昨日访问人数</div><div class="value">${fmtNum(y.visitUv)}</div></article>
      <article class="card"><div class="label">昨日新用户</div><div class="value">${fmtNum(y.visitUvNew)}</div></article>
      <article class="card"><div class="label">昨日打开次数</div><div class="value">${fmtNum(y.sessionCnt)}</div></article>
      <article class="card"><div class="label">昨日访问次数</div><div class="value">${fmtNum(y.visitPv)}</div></article>
      <article class="card"><div class="label">人均停留（秒）</div><div class="value">${fmtNum(y.stayTimeUv)}</div></article>
      <article class="card"><div class="label">平均访问深度</div><div class="value">${fmtNum(y.visitDepth)}</div></article>
    </section>
    <section class="panel"><div class="chart-wrap"><canvas id="wx-trend-canvas"></canvas></div></section>
    <section class="panel">
      <h3>来过的人</h3>
      ${renderPortrait(data.portrait)}
    </section>
    <section class="panel">
      <h3>第二天又来的人</h3>
      ${
        data.retain
          ? `<p>${esc(data.retain.refDate)} 新增的人里，第二天又来了 ${esc(data.retain.count)} 人，占 ${pct(data.retain.rate)}</p>`
          : `<p class="muted">暂无</p>`
      }
    </section>
  `;
  bindRange(content, "tiezi_wx_range", reload);
  renderWxTrend(document.getElementById("wx-trend-canvas"), data.trend || []);
}

function renderPortrait(p) {
  if (!p) return `<p class="muted">暂无</p>`;
  const block = (title, items) => {
    if (!items?.length) return "";
    return `<div><h4>${esc(title)}</h4><ul class="wx-portrait-list">${items.map((x) => `<li>${esc(x.name)} · ${esc(x.value)}</li>`).join("")}</ul></div>`;
  };
  return (
    block("性别", p.genders) +
    block("年龄", p.ages) +
    block("省份", p.provinces) +
    block("平台", p.platforms) || `<p class="muted">暂无</p>`
  );
}
