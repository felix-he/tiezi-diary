/** AI 成本账本、调用统计、数据备份与档位限额。 */
import { asItems, dash, esc, fmtTime, pct, yuanText } from "./format.js";
import { mountPlanLimitsForm, planLimitsPanelHtml } from "./plans.js";
import { emptyPanel, errorPanel, rethrowIfAbort, subtabsHtml, toast } from "./ui.js";

function opsTabs(tab) {
  return subtabsHtml([
    { href: "#/ops", label: "成本账本", on: tab === "cost" },
    { href: "#/ai", label: "调用统计", on: tab === "ai" },
    { href: "#/ops/backup", label: "数据备份", on: tab === "backup" },
    { href: "#/ops/limits", label: "档位限额", on: tab === "limits" },
  ]);
}

function bindRange(content, key, reload) {
  content.querySelectorAll("[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem(key, btn.getAttribute("data-range") || "7");
      reload();
    });
  });
}

function costOf(row) {
  return row.costYuan ?? row.aiCostYuan ?? row.yuan ?? row.cost ?? row.totalYuan;
}

function costRows(items, group) {
  return items
    .map((row) => {
      if (group === "user") {
        return `<tr>
          <td>${esc(row.nick || row.nickname || "—")}<div class="mono">${esc(row.openidMasked || "")}</div></td>
          <td class="mono">${esc(dash(row.userId ?? row.id))}</td>
          <td class="num">${esc(dash(row.talks ?? row.talkCount))}</td>
          <td class="num">${esc(dash(row.photos ?? row.photoCount))}</td>
          <td class="num">${esc(yuanText(costOf(row), row.costNanos))}</td>
        </tr>`;
      }
      return `<tr>
        <td class="nowrap">${esc(row.date || row.day || row.ymd || "—")}</td>
        <td class="num">${esc(dash(row.talks ?? row.talkCount))}</td>
        <td class="num">${esc(dash(row.photos ?? row.photoCount))}</td>
        <td class="num">${esc(yuanText(costOf(row), row.costNanos))}</td>
      </tr>`;
    })
    .join("");
}

/** 成本账本。接口未就绪或字段缺失时给空状态。 */
export async function renderAiCost({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_cost_range") || "7";
  const group = sessionStorage.getItem("tiezi_cost_group") === "user" ? "user" : "day";
  let data;
  try {
    data = await api(`/ai-cost?range=${encodeURIComponent(range)}&group=${encodeURIComponent(group)}`);
  } catch (e) {
    rethrowIfAbort(e);
    content.innerHTML = `${opsTabs("cost")}${errorPanel(e.message || "成本账本暂时拿不到")}`;
    return;
  }
  const items = asItems(data);
  const total = data.totalYuan ?? data.costYuan ?? data.total;
  content.innerHTML = `
    ${opsTabs("cost")}
    <div class="toolbar">
      ${["7", "30", "all"]
        .map((s) => {
          const label = s === "all" ? "全部" : `近 ${s} 天`;
          return `<button class="chip ${range === s ? "on" : ""}" data-range="${s}" type="button">${label}</button>`;
        })
        .join("")}
      <button class="chip ${group === "day" ? "on" : ""}" data-group="day" type="button">按天</button>
      <button class="chip ${group === "user" ? "on" : ""}" data-group="user" type="button">按用户</button>
    </div>
    <section class="cards">
      <article class="card"><div class="label">合计费用</div><div class="value">${esc(
        total == null || total === "" ? "—" : yuanText(total)
      )}</div></article>
    </section>
    <section class="panel">
      ${
        items.length
          ? `<div class="table-wrap"><table class="tbl">
              <thead><tr>${
                group === "user"
                  ? `<th>用户</th><th>编号</th><th class="num">对话</th><th class="num">识图</th><th class="num">费用</th>`
                  : `<th>日期</th><th class="num">对话</th><th class="num">识图</th><th class="num">费用</th>`
              }</tr></thead>
              <tbody>${costRows(items, group)}</tbody>
            </table></div>`
          : emptyPanel("这段时间还没有成本记录")
      }
    </section>
  `;
  bindRange(content, "tiezi_cost_range", reload);
  content.querySelectorAll("[data-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem("tiezi_cost_group", btn.getAttribute("data-group") || "day");
      reload();
    });
  });
}

/** 调用统计。保留聊着写次数，兼容旧导航。 */
export async function renderAi({ content, api, reload }) {
  const range = sessionStorage.getItem("tiezi_ai_range") || "7";
  const data = await api(`/ai?range=${encodeURIComponent(range)}`);
  const talk = data.talk || {};
  const pageText = data.pageText || {};
  content.innerHTML = `
    ${opsTabs("ai")}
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
      <article class="card"><div class="label">正文整理次数</div><div class="value">${esc(pageText.total || 0)}</div></article>
    </section>
  `;
  bindRange(content, "tiezi_ai_range", reload);
}

function fileSize(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return "—";
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

function fileTime(f) {
  if (f.stamp || f.mtime || f.createdAt || f.backedUpAt) {
    return fmtTime(f.stamp || f.mtime || f.createdAt || f.backedUpAt);
  }
  if (f.stampMs) return fmtTime(new Date(Number(f.stampMs)).toISOString());
  if (f.mtimeMs) return fmtTime(new Date(Number(f.mtimeMs)).toISOString());
  return "—";
}

/** 路径在分隔符后插入换行机会，避免目录名从中间断开。 */
function breakablePath(value) {
  const text = dash(value);
  if (text == null || text === "" || text === "—") return esc(text);
  return esc(String(text)).replace(/([\\\\/])/g, "$1<wbr>");
}

/** 没有备份时写「尚未备份」，不显示容易被看成失败的破折号。 */
function latestText(latest, fileCount) {
  if (latest == null || latest === "" || latest === "—") return fileCount ? "—" : "尚未备份";
  const t = fmtTime(latest);
  return t === "—" ? String(latest) : t;
}

/** 备份状态与立即备份。 */
export async function renderBackup({ content, api, reload }) {
  let data;
  try {
    data = await api("/backup");
  } catch (e) {
    rethrowIfAbort(e);
    content.innerHTML = `${opsTabs("backup")}
      <button type="button" id="backup-run-btn" class="btn sm accent">立即备份</button>
      <table id="backup-file-table" class="tbl" hidden></table>
      ${errorPanel(e.message || "备份信息暂时拿不到")}`;
    return;
  }
  const files = asItems(data);
  const enabled = data.enabled;
  const latest = data.latestAt || data.latestTime || data.latest?.time || data.lastBackupAt || files[0] && fileTime(files[0]);
  content.innerHTML = `
    ${opsTabs("backup")}
    <section class="cards">
      <article class="card"><div class="label">备份开关</div><div class="value">${
        enabled == null ? "—" : enabled ? "已开启" : "未开启"
      }</div></article>
      <article class="card"><div class="label">备份目录</div><div class="value backup-dir">${breakablePath(data.dir || data.backupDir)}</div></article>
      <article class="card"><div class="label">最近一次</div><div class="value backup-dir">${esc(latestText(latest, files.length))}</div></article>
    </section>
    <div class="toolbar">
      <button type="button" id="backup-run-btn" class="btn sm accent">立即备份</button>
    </div>
    <section class="panel">
      ${
        files.length
          ? `<div class="table-wrap"><table id="backup-file-table" class="tbl">
              <thead><tr><th>文件名</th><th>时间</th><th class="num">大小</th></tr></thead>
              <tbody>${files
                .map(
                  (f) => `<tr>
                    <td class="mono">${esc(f.name || f.file || "—")}</td>
                    <td class="nowrap">${esc(fileTime(f))}</td>
                    <td class="num">${esc(fileSize(f.size ?? f.bytes))}</td>
                  </tr>`
                )
                .join("")}</tbody>
            </table></div>`
          : `<table id="backup-file-table" class="tbl" hidden></table>${emptyPanel("还没有备份文件。点上方「立即备份」可以马上生成一份。")}`
      }
    </section>
  `;
  const run = async (btn) => {
    if (btn) btn.disabled = true;
    try {
      await api("/backup", { method: "POST", body: JSON.stringify({}) });
      toast("备份完成");
      reload();
    } catch (e) {
      toast(e.message || "备份失败", false);
      if (btn) btn.disabled = false;
    }
  };
  document.getElementById("backup-run-btn")?.addEventListener("click", (e) => run(e.currentTarget));
}

/** 档位限额子页。 */
export async function renderPlanLimits({ content, api }) {
  let limits;
  try {
    limits = await api("/plan-limits");
  } catch (e) {
    rethrowIfAbort(e);
    content.innerHTML = `${opsTabs("limits")}${errorPanel(e.message)}`;
    return;
  }
  content.innerHTML = `${opsTabs("limits")}${planLimitsPanelHtml(limits)}`;
  mountPlanLimitsForm(api);
}
