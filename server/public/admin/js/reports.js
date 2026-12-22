import { renderTrend, renderWxTrend } from "./charts.js";
import { esc, pct } from "./format.js";

function bindRange(content, key, reload) {
  content.querySelectorAll("[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem(key, btn.getAttribute("data-range") || "7");
      reload();
    });
  });
}

function fmtDau(dau) {
  if (!dau || dau.value == null) return { value: "暂无数据", hint: "访问人数第二天更新，这次没取到" };
  return { value: String(dau.value), hint: `${dau.date} 的访问人数` };
}

export async function renderOverview({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_range") === "30" ? 30 : 7;
  const data = await api(`/overview?range=${range}`);
  const dau = fmtDau(data.cards.dau);
  content.innerHTML = `
    <div class="toolbar">
      <button class="chip ${range === 7 ? "on" : ""}" data-range="7" type="button">近 7 天</button>
      <button class="chip ${range === 30 ? "on" : ""}" data-range="30" type="button">近 30 天</button>
      ${data.trend.dauDegraded ? `<span class="muted">有几天的访问人数还没有</span>` : ""}
    </div>
    <section class="cards">
      <article class="card"><div class="label">日活</div><div class="value">${esc(dau.value)}</div><div class="hint">${esc(dau.hint)}</div></article>
      <article class="card"><div class="label">累计用户</div><div class="value">${esc(data.cards.userCount)}</div></article>
      <article class="card"><div class="label">累计日记</div><div class="value">${esc(data.cards.entryCount)}</div></article>
      <article class="card"><div class="label">今日日记</div><div class="value">${esc(data.cards.todayEntries)}</div></article>
      <article class="card"><div class="label">待处理反馈</div><div class="value">${esc(data.cards.pendingFeedback)}</div></article>
    </section>
    <section class="panel"><div class="chart-wrap"><canvas id="trend-canvas"></canvas></div></section>
  `;
  bindRange(content, "tiezi_range", reload);
  renderTrend(document.getElementById("trend-canvas"), data.trend);
}

function fmtNum(v) {
  if (v == null || v === "") return "暂无";
  return esc(v);
}

export async function renderAi({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_ai_range") || "7";
  const data = await api(`/ai?range=${encodeURIComponent(range)}`);
  const talk = data.talk || {};
  content.innerHTML = `
    <div class="toolbar">
      ${["7", "30", "all"]
        .map((s) => {
          const label = s === "all" ? "全部" : `近 ${s} 天`;
          return `<button class="chip ${range === s ? "on" : ""}" data-range="${s}" type="button">${label}</button>`;
        })
        .join("")}
      <span class="muted">超时计入失败</span>
    </div>
    <section class="cards">
      <article class="card"><div class="label">聊着写次数</div><div class="value">${esc(talk.total || 0)}</div></article>
      <article class="card"><div class="label">聊着写失败率</div><div class="value">${pct(talk.failRate)}</div></article>
      <article class="card"><div class="label">聊着写超时</div><div class="value">${esc(talk.timeout || 0)}</div></article>
    </section>
  `;
  bindRange(content, "tiezi_ai_range", reload);
}

export async function renderWx({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_wx_range") === "30" ? 30 : 7;
  const data = await api(`/wx?range=${range}`);
  const y = data.yesterday || {};
  content.innerHTML = `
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
    return `<div><h4>${esc(title)}</h4><ul>${items.map((x) => `<li>${esc(x.name)} · ${esc(x.value)}</li>`).join("")}</ul></div>`;
  };
  return (
    block("性别", p.genders) +
    block("年龄", p.ages) +
    block("省份", p.provinces) +
    block("平台", p.platforms) || `<p class="muted">暂无</p>`
  );
}
