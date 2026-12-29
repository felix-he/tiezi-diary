/** 体验包默认配置、模板与已发放列表；供用户页发放和历史抽屉复用。 */
import { asItems, dash, esc, fmtTime, yuanFromNanos, yuanInputValue, yuanNumber, yuanText } from "./format.js";
import {
  bindPager,
  confirmAction,
  emptyPanel,
  errorPanel,
  loadList,
  openDrawer,
  openModal,
  pagerHtml,
  rethrowIfAbort,
  setPageOffset,
  toast,
} from "./ui.js";

const OFF_PACKS = "tiezi_packs_off";
const PACK_STATUS = "tiezi_pack_status";
const PACK_Q = "tiezi_pack_q";
const PACK_TPL = "tiezi_pack_tpl";
const PACK_EXPIRING = "tiezi_pack_expiring";

export function packStatusPill(status) {
  if (status === "active") return '<span class="pill ok">生效中</span>';
  if (status === "exhausted") return '<span class="pill warn">已用尽</span>';
  if (status === "expired") return '<span class="pill muted">已过期</span>';
  if (status === "revoked") return '<span class="pill bad">已撤销</span>';
  return `<span class="pill">${esc(status || "—")}</span>`;
}

function packUsable(pack) {
  return pack?.status === "active";
}

function costYuanOf(row) {
  if (row?.costCapYuan != null) return yuanInputValue(row.costCapYuan);
  if (row?.costCapNanos != null) return yuanFromNanos(row.costCapNanos);
  return "";
}

function usedTotal(used, total) {
  return `${dash(used)} / ${dash(total)}`;
}

function quotaLine(pack) {
  const talkUsed = pack.talksUsed ?? pack.talks?.used;
  const talkAll = pack.talkQuota ?? pack.talks?.limit;
  const photoUsed = pack.photosUsed ?? pack.photos?.used;
  const photoAll = pack.photoQuota ?? pack.photos?.limit;
  const costUsed = pack.costUsedYuan ?? pack.cost?.usedYuan;
  const costAll = pack.costCapYuan ?? pack.cost?.capYuan;
  return `对话 ${usedTotal(talkUsed, talkAll)} · 识图 ${usedTotal(photoUsed, photoAll)} · 费用 ${yuanText(costUsed)} / ${yuanText(costAll, pack.costCapNanos)}`;
}

function configSummaryText(c) {
  const auto = c.autoGrantNewUser !== false ? "新用户会自动发放" : "新用户不自动发放";
  const days = c.validDays ?? "—";
  const talk = c.talkQuota ?? "—";
  const photo = c.photoQuota ?? "—";
  const rawCost = c.costCapYuan != null ? c.costCapYuan : c.costCapNanos != null ? yuanFromNanos(c.costCapNanos) : "—";
  const cost = rawCost !== "" && rawCost !== "—" && Number.isFinite(Number(rawCost)) ? yuanNumber(rawCost) : rawCost;
  const note = c.note ? `备注：${c.note}` : "无备注";
  return `${auto}。有效 ${days} 天，对话 ${talk} 轮，识图 ${photo} 张，费用上限 ${cost} 元。${note}`;
}

function readConfigForm() {
  return {
    autoGrantNewUser: Boolean(document.getElementById("trial-auto-grant")?.checked),
    validDays: document.getElementById("trial-valid-days")?.value.trim() || "",
    photoQuota: document.getElementById("trial-photo-quota")?.value.trim() || "",
    talkQuota: document.getElementById("trial-talk-quota")?.value.trim() || "",
    costCapYuan: document.getElementById("trial-cost-yuan")?.value.trim() || "",
    note: document.getElementById("trial-config-note")?.value.trim() || "",
  };
}

function fillSummary() {
  const el = document.getElementById("trial-config-summary");
  if (!el) return;
  const body = readConfigForm();
  el.textContent = configSummaryText({
    ...body,
    costCapYuan: body.costCapYuan,
  });
}

function configCardHtml(config, error) {
  if (error) {
    return `<section class="panel trial-config-panel"><h3 class="panel-title">默认规则</h3>
      <input id="trial-auto-grant" type="checkbox" hidden />
      <input id="trial-valid-days" hidden />
      <input id="trial-talk-quota" hidden />
      <input id="trial-photo-quota" hidden />
      <input id="trial-cost-yuan" hidden />
      <input id="trial-config-note" hidden />
      <p id="trial-config-summary" hidden></p>
      <button type="button" id="trial-config-save" hidden>保存默认规则</button>
      ${errorPanel(error)}</section>`;
  }
  const c = config || {};
  const checked = c.autoGrantNewUser !== false ? " checked" : "";
  const costYuan = c.costCapYuan != null ? yuanInputValue(c.costCapYuan) : c.costCapNanos != null ? yuanFromNanos(c.costCapNanos) : "";
  return `
    <section class="panel trial-config-panel">
      <h3 class="panel-title">默认规则</h3>
      <p class="muted panel-lead">保存后立即生效，只影响之后新发的体验包。</p>
      <div class="plan-limits-grid">
        <label class="field"><span><input id="trial-auto-grant" type="checkbox"${checked} /> 新用户自动发放默认体验包</span></label>
        <label class="field"><span>有效天数</span><input id="trial-valid-days" type="number" min="0" step="1" value="${esc(c.validDays)}" /></label>
        <label class="field"><span>总对话轮次</span><input id="trial-talk-quota" type="number" min="0" step="1" value="${esc(c.talkQuota)}" /></label>
        <label class="field"><span>总识图张数</span><input id="trial-photo-quota" type="number" min="0" step="1" value="${esc(c.photoQuota)}" /></label>
        <label class="field"><span>费用上限（元）</span><input id="trial-cost-yuan" type="number" min="0" step="0.01" value="${esc(costYuan)}" /></label>
        <label class="field"><span>备注</span><input id="trial-config-note" type="text" maxlength="200" value="${esc(c.note || "")}" /></label>
      </div>
      <p id="trial-config-summary" class="muted">${esc(configSummaryText(c))}</p>
      <button type="button" id="trial-config-save" class="btn sm primary">保存默认规则</button>
    </section>`;
}

function templateRows(items) {
  return items
    .map((t) => {
      const on = t.enabled !== false;
      return `<tr>
        <td>${esc(t.name || "—")}</td>
        <td class="num">${esc(dash(t.validDays))}</td>
        <td class="num">${esc(dash(t.talkQuota))}</td>
        <td class="num">${esc(dash(t.photoQuota))}</td>
        <td class="num">${esc(yuanText(t.costCapYuan, t.costCapNanos))}</td>
        <td>${on ? '<span class="pill ok">启用</span>' : '<span class="pill muted">停用</span>'}</td>
        <td class="num">${esc(dash(t.grantedCount))}</td>
        <td class="nowrap">${esc(fmtTime(t.createdAt))}</td>
        <td class="row-actions">
          <button class="btn sm btn-action" type="button" data-tpl-edit="${esc(t.id)}">编辑</button>
          <button class="btn sm btn-action" type="button" data-tpl-toggle="${esc(t.id)}" data-enabled="${on ? "1" : "0"}">${on ? "停用" : "启用"}</button>
          <button class="btn sm btn-action" type="button" data-tpl-delete="${esc(t.id)}">删除</button>
        </td>
      </tr>`;
    })
    .join("");
}

function templatesCardHtml(items, error) {
  if (error) {
    return `<section class="panel"><h3 class="panel-title">活动模板</h3>
      <button type="button" id="trial-tpl-create-btn" class="btn sm accent">新建模板</button>
      <table id="trial-tpl-table" class="tbl" hidden></table>
      ${errorPanel(error)}</section>`;
  }
  return `
    <section class="panel">
      <div class="toolbar trial-panel-head">
        <h3 class="panel-title">活动模板</h3>
        <button type="button" id="trial-tpl-create-btn" class="btn sm accent">新建模板</button>
      </div>
      ${
        items.length
          ? `<div class="table-wrap"><table id="trial-tpl-table" class="tbl">
              <thead><tr><th>名称</th><th class="num">天数</th><th class="num">对话</th><th class="num">识图</th><th class="num">费用上限</th><th>状态</th><th class="num">已发放</th><th>创建时间</th><th>操作</th></tr></thead>
              <tbody>${templateRows(items)}</tbody>
            </table></div>`
          : `<table id="trial-tpl-table" class="tbl" hidden></table>${emptyPanel("还没有活动模板。点右上角「新建模板」可以创建。")}`
      }
    </section>`;
}

/** 已发放列表来源只显示一次：模板名、新用户默认或手动自定义。 */
function packSourceText(p) {
  const label = String(p?.sourceLabel || "").trim();
  if (label) return label;
  if (p?.source === "default_new_user") return "新用户默认";
  const name = String(p?.templateName || "").trim();
  if (name) return name;
  if (p?.source === "template" || p?.source === "campaign") return "活动模板";
  if (p?.source === "manual") return "手动自定义";
  return p?.source || "—";
}

/** 用户列：昵称一行，打码标识与编号同一行且不从中间断开。 */
function packUserCell(p) {
  const nick = p.nick || p.userNick || p.nickname || "—";
  const mask = p.openidMasked || p.userOpenidMasked || "";
  const uid = p.userId ?? "—";
  const meta = [mask, uid !== "—" && uid !== "" ? `#${uid}` : ""].filter(Boolean).join(" · ");
  return `<div class="user-cell"><div class="user-nick">${esc(nick)}</div>${
    meta ? `<div class="mono user-id">${esc(meta)}</div>` : ""
  }</div>`;
}

function packRows(items) {
  return items
    .map((p) => {
      const revoked = p.status === "revoked";
      return `<tr>
        <td class="num">${esc(p.id)}</td>
        <td class="user-col">${packUserCell(p)}</td>
        <td>${esc(packSourceText(p))}</td>
        <td>${packStatusPill(p.status)}</td>
        <td>${revoked ? "已撤销，不能再用" : esc(quotaLine(p))}</td>
        <td class="nowrap">${esc(fmtTime(p.grantedAt))}</td>
        <td class="nowrap">${esc(fmtTime(p.expiresAt))}</td>
        <td class="row-actions">
          ${
            revoked
              ? ""
              : `<button class="btn sm btn-action" type="button" data-pack-revoke="${esc(p.id)}">撤销</button>`
          }
          <button class="btn sm btn-action" type="button" data-pack-delete="${esc(p.id)}">删除</button>
        </td>
      </tr>`;
    })
    .join("");
}

function packTableHtml(items) {
  if (!items.length) {
    return `<table id="trial-pack-table" class="tbl" hidden></table>${emptyPanel("还没有符合条件的体验包", `<button type="button" class="btn sm accent" data-open-grant>发放体验包</button>`)}`;
  }
  return `<div class="table-wrap"><table id="trial-pack-table" class="tbl">
    <thead><tr><th class="num">编号</th><th>用户</th><th>来源</th><th>状态</th><th>用量</th><th>发放时间</th><th>到期时间</th><th></th></tr></thead>
    <tbody>${packRows(items)}</tbody>
  </table></div>`;
}

function templateFormHtml(tpl) {
  const t = tpl || {};
  return `
    <h3>${tpl ? "编辑模板" : "新建模板"}</h3>
    <div class="plan-limits-grid">
      <label class="field"><span>名称</span><input id="tpl-name" type="text" maxlength="80" value="${esc(t.name || "")}" /></label>
      <label class="field"><span>备注</span><input id="tpl-note" type="text" maxlength="200" value="${esc(t.note || "")}" /></label>
      <label class="field"><span>有效天数</span><input id="tpl-valid-days" type="number" min="0" step="1" value="${esc(t.validDays ?? "")}" /></label>
      <label class="field"><span>对话轮次</span><input id="tpl-talk-quota" type="number" min="0" step="1" value="${esc(t.talkQuota ?? "")}" /></label>
      <label class="field"><span>识图张数</span><input id="tpl-photo-quota" type="number" min="0" step="1" value="${esc(t.photoQuota ?? "")}" /></label>
      <label class="field"><span>费用上限（元）</span><input id="tpl-cost-yuan" type="number" min="0" step="0.01" value="${esc(costYuanOf(t))}" /></label>
      <label class="field"><span><input id="tpl-enabled" type="checkbox"${t.enabled === false ? "" : " checked"} /> 启用</span></label>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-modal-close>取消</button>
      <button type="button" class="btn accent" id="tpl-save">保存</button>
    </div>`;
}

function grantFormHtml({ userId, nick, templates, lockUser }) {
  const options = (templates || [])
    .filter((t) => t.enabled !== false)
    .map((t) => `<option value="${esc(t.id)}">${esc(t.name || t.note || "模板")}</option>`)
    .join("");
  return `
    <h3>发放体验包</h3>
    ${
      lockUser
        ? `<p class="muted">${esc(nick || "用户")} · #${esc(userId)}</p><input type="hidden" id="grant-user-id" value="${esc(userId)}" />`
        : `<div class="plan-limits-grid">
            <label class="field"><span>用户编号</span><input id="grant-user-id" type="number" min="1" step="1" value="${esc(userId || "")}" /></label>
            <label class="field"><span>按昵称或编号查找</span><input id="grant-user-q" type="search" placeholder="输入后点查找" /></label>
            <button type="button" class="btn sm btn-action" id="grant-user-search">查找</button>
          </div>
          <div id="grant-user-hits" class="muted"></div>`
    }
    <div class="plan-limits-grid">
      <label class="field"><span>发放方式</span>
        <select id="grant-mode">
          <option value="default">套用默认规则</option>
          <option value="template">使用活动模板</option>
          <option value="custom">自定义额度</option>
        </select>
      </label>
      <label class="field"><span>活动模板</span><select id="grant-template"><option value="">请选择</option>${options}</select></label>
      <label class="field"><span>有效天数</span><input id="grant-valid-days" type="number" min="0" step="1" /></label>
      <label class="field"><span>对话轮次</span><input id="grant-talk-quota" type="number" min="0" step="1" /></label>
      <label class="field"><span>识图张数</span><input id="grant-photo-quota" type="number" min="0" step="1" /></label>
      <label class="field"><span>费用上限（元）</span><input id="grant-cost-yuan" type="number" min="0" step="0.01" /></label>
      <label class="field"><span>备注</span><input id="grant-note" type="text" maxlength="200" /></label>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-modal-close>取消</button>
      <button type="button" class="btn accent" id="grant-submit">发放</button>
    </div>`;
}

function syncGrantMode(root) {
  const mode = root.querySelector("#grant-mode")?.value || "default";
  const custom = mode === "custom";
  const tpl = mode === "template";
  ["grant-valid-days", "grant-talk-quota", "grant-photo-quota", "grant-cost-yuan"].forEach((id) => {
    const el = root.querySelector(`#${id}`);
    if (el) el.disabled = !custom;
  });
  const sel = root.querySelector("#grant-template");
  if (sel) sel.disabled = !tpl;
}

function grantBodyFrom(root) {
  const mode = root.querySelector("#grant-mode")?.value || "default";
  const note = root.querySelector("#grant-note")?.value.trim() || "";
  if (mode === "default") return { useDefault: true, note };
  const body = { useDefault: false, note };
  if (mode === "template") {
    const templateId = root.querySelector("#grant-template")?.value;
    if (templateId) body.templateId = Number(templateId);
    return body;
  }
  const take = (id, key) => {
    const raw = root.querySelector(`#${id}`)?.value.trim();
    if (raw) body[key] = raw;
  };
  take("grant-valid-days", "validDays");
  take("grant-talk-quota", "talkQuota");
  take("grant-photo-quota", "photoQuota");
  take("grant-cost-yuan", "costCapYuan");
  return body;
}

async function loadTemplates(api) {
  try {
    const listed = await api("/trial-pack-templates");
    return asItems(listed);
  } catch (error) {
    rethrowIfAbort(error);
    return [];
  }
}

/** 打开发放弹层。lockUser 时不再选人。 */
export async function openGrantModal(api, reload, { userId, nick, lockUser } = {}) {
  const templates = await loadTemplates(api);
  const root = openModal(grantFormHtml({ userId, nick, templates, lockUser }));
  const mode = root.querySelector("#grant-mode");
  mode?.addEventListener("change", () => syncGrantMode(root));
  syncGrantMode(root);
  root.querySelector("#grant-template")?.addEventListener("change", () => {
    const id = root.querySelector("#grant-template")?.value;
    const selected = templates.find((t) => String(t.id) === String(id));
    if (!selected) return;
    const setVal = (sel, v) => {
      const el = root.querySelector(sel);
      if (el) el.value = v == null ? "" : String(v);
    };
    setVal("#grant-valid-days", selected.validDays);
    setVal("#grant-talk-quota", selected.talkQuota);
    setVal("#grant-photo-quota", selected.photoQuota);
    setVal("#grant-cost-yuan", costYuanOf(selected));
    const note = root.querySelector("#grant-note");
    if (note && !note.value) note.value = selected.note || selected.name || "";
  });
  root.querySelector("#grant-user-search")?.addEventListener("click", async () => {
    const q = root.querySelector("#grant-user-q")?.value.trim() || "";
    const hits = root.querySelector("#grant-user-hits");
    if (!hits) return;
    hits.textContent = "查找中…";
    try {
      const data = await api(`/users?q=${encodeURIComponent(q)}&limit=8&offset=0`);
      const items = asItems(data);
      hits.innerHTML = items.length
        ? items
            .map(
              (u) =>
                `<button type="button" class="btn sm btn-action" data-pick-user="${esc(u.id)}">${esc(u.nick)} #${esc(u.id)}</button>`
            )
            .join(" ")
        : "没有找到用户";
      hits.querySelectorAll("[data-pick-user]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const input = root.querySelector("#grant-user-id");
          if (input) input.value = btn.getAttribute("data-pick-user") || "";
        });
      });
    } catch (e) {
      rethrowIfAbort(e);
      hits.textContent = e.message || "查找失败";
    }
  });
  root.querySelector("#grant-submit")?.addEventListener("click", async () => {
    const uid = Number(root.querySelector("#grant-user-id")?.value);
    if (!Number.isSafeInteger(uid) || uid <= 0) {
      toast("请填写有效的用户编号", false);
      return;
    }
    const btn = root.querySelector("#grant-submit");
    if (btn) btn.disabled = true;
    try {
      await api(`/users/${uid}/trial-packs`, { method: "POST", body: JSON.stringify(grantBodyFrom(root)) });
      toast("已发放体验包");
      root.remove();
      reload?.();
    } catch (e) {
      toast(e.message || "发放失败", false);
      if (btn) btn.disabled = false;
    }
  });
}

async function revokePack(api, id, reload) {
  const ok = await confirmAction({
    title: "撤销体验包",
    message: "撤销后这份体验包不能再使用，记录还在。确定撤销？",
    okLabel: "撤销",
  });
  if (!ok) return;
  try {
    await api(`/trial-packs/${id}/revoke`, { method: "POST", body: JSON.stringify({}) });
    toast("已撤销");
    reload?.();
  } catch (e) {
    toast(e.message || "撤销失败", false);
  }
}

async function deletePack(api, id, reload) {
  const ok = await confirmAction({
    title: "删除体验包",
    message: "删除后无法恢复。确定删除这份体验包？",
    okLabel: "删除",
  });
  if (!ok) return;
  try {
    await api(`/trial-packs/${id}`, { method: "DELETE" });
    toast("已删除");
    reload?.();
  } catch (e) {
    toast(e.message || "删除失败", false);
  }
}

function historyRows(items, usableOnlyHint) {
  if (!items.length) return emptyPanel("这个用户还没有体验包");
  const rows = items
    .map((p) => `<tr>
      <td class="num">${esc(p.id)}</td>
      <td>${packStatusPill(p.status)}</td>
      <td>${esc(packSourceText(p))}</td>
      <td>${p.status === "revoked" ? "已撤销，不能再用" : esc(quotaLine(p))}</td>
      <td class="nowrap">${esc(fmtTime(p.expiresAt))}</td>
      <td class="row-actions">
        ${p.status === "revoked" ? "" : `<button class="btn sm btn-action" type="button" data-pack-revoke="${esc(p.id)}">撤销</button>`}
        <button class="btn sm btn-action" type="button" data-pack-delete="${esc(p.id)}">删除</button>
      </td>
    </tr>`)
    .join("");
  return `${usableOnlyHint}<div class="table-wrap"><table class="tbl">
    <thead><tr><th>#</th><th>状态</th><th>来源</th><th>用量</th><th>到期</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

/** 用户体验包历史抽屉：可撤销或硬删除。 */
export async function openPackHistory(api, reload, userId, nick) {
  const root = openDrawer(`<div class="toolbar trial-panel-head"><h3>${esc(nick || "用户")} 的体验包</h3>
    <button type="button" class="btn sm btn-action" data-drawer-close>关闭</button></div>
    <div id="pack-history-body"><div class="skeleton"></div></div>`, "drawer-pack-history");
  const body = root.querySelector("#pack-history-body");
  const paint = async () => {
    if (!body) return;
    try {
      let data;
      try {
        data = await api(`/users/${userId}/trial-packs`);
      } catch (error) {
        rethrowIfAbort(error);
        data = await api(`/trial-packs?userId=${encodeURIComponent(userId)}`);
      }
      const items = asItems(data);
      const usable = items.filter(packUsable).length;
      body.innerHTML = historyRows(items, `<p class="muted">当前可用 ${esc(usable)} 份。已撤销的体验包不会显示为可用。</p>`);
      body.querySelectorAll("[data-pack-revoke]").forEach((btn) => {
        btn.addEventListener("click", () => revokePack(api, btn.getAttribute("data-pack-revoke"), paint));
      });
      body.querySelectorAll("[data-pack-delete]").forEach((btn) => {
        btn.addEventListener("click", () => deletePack(api, btn.getAttribute("data-pack-delete"), paint));
      });
    } catch (e) {
      rethrowIfAbort(e);
      body.innerHTML = errorPanel(e.message);
    }
  };
  await paint();
  root.addEventListener("click", (e) => {
    if (e.target === root || e.target.closest("[data-drawer-close]")) reload?.();
  });
}

function bindPackActions(root, api, reload) {
  root.querySelectorAll("[data-pack-revoke]").forEach((btn) => {
    btn.addEventListener("click", () => revokePack(api, btn.getAttribute("data-pack-revoke"), reload));
  });
  root.querySelectorAll("[data-pack-delete]").forEach((btn) => {
    btn.addEventListener("click", () => deletePack(api, btn.getAttribute("data-pack-delete"), reload));
  });
}

function openTemplateModal(api, reload, tpl) {
  const root = openModal(templateFormHtml(tpl));
  root.querySelector("#tpl-save")?.addEventListener("click", async () => {
    const body = {
      name: root.querySelector("#tpl-name")?.value.trim() || "",
      note: root.querySelector("#tpl-note")?.value.trim() || "",
      validDays: root.querySelector("#tpl-valid-days")?.value.trim() || "",
      talkQuota: root.querySelector("#tpl-talk-quota")?.value.trim() || "",
      photoQuota: root.querySelector("#tpl-photo-quota")?.value.trim() || "",
      costCapYuan: root.querySelector("#tpl-cost-yuan")?.value.trim() || "",
      enabled: Boolean(root.querySelector("#tpl-enabled")?.checked),
    };
    try {
      if (tpl?.id) await api(`/trial-pack-templates/${tpl.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api("/trial-pack-templates", { method: "POST", body: JSON.stringify(body) });
      toast("模板已保存");
      root.remove();
      reload?.();
    } catch (e) {
      toast(e.message || "保存失败", false);
    }
  });
}

/** 体验包运营页：默认规则、模板、已发放列表。 */
export async function renderTrialPacks({ content, api, reload }) {
  const status = sessionStorage.getItem(PACK_STATUS) || "";
  const q = sessionStorage.getItem(PACK_Q) || "";
  const templateId = sessionStorage.getItem(PACK_TPL) || "";
  const expiring = sessionStorage.getItem(PACK_EXPIRING) === "1";

  const [configRes, tplRes] = await Promise.all([
    api("/trial-pack-config").then(
      (v) => ({ ok: true, v }),
      (e) => {
        rethrowIfAbort(e);
        return { ok: false, e };
      }
    ),
    api("/trial-pack-templates").then(
      (v) => ({ ok: true, v }),
      (e) => {
        rethrowIfAbort(e);
        return { ok: false, e };
      }
    ),
  ]);
  const templates = tplRes.ok ? asItems(tplRes.v) : [];

  const filters = {};
  if (status) filters.status = status;
  if (q) filters.q = q;
  if (templateId) filters.templateId = templateId;
  if (expiring) filters.expiring = "1";

  let packsError = "";
  let packData = { total: 0, items: [] };
  let offset = 0;
  try {
    const loaded = await loadList(api, "/trial-packs", OFF_PACKS, filters);
    packData = loaded.data || packData;
    offset = loaded.offset;
  } catch (e) {
    rethrowIfAbort(e);
    packsError = e.message || "体验包列表加载失败";
  }
  const items = asItems(packData);

  const tplOptions = templates
    .map((t) => `<option value="${esc(t.id)}"${String(t.id) === String(templateId) ? " selected" : ""}>${esc(t.name || t.id)}</option>`)
    .join("");

  content.innerHTML = `
    <div class="toolbar">
      <button type="button" class="btn sm accent" data-open-grant>发放体验包</button>
    </div>
    ${configCardHtml(configRes.ok ? configRes.v.config || configRes.v : {}, configRes.ok ? "" : configRes.e.message)}
    ${templatesCardHtml(templates, tplRes.ok ? "" : tplRes.e.message)}
    <section class="panel">
      <h3 class="panel-title">已发放</h3>
      <div class="toolbar">
        <select id="trial-pack-status-filter" class="field">
          <option value="">全部状态</option>
          <option value="active"${status === "active" ? " selected" : ""}>生效中</option>
          <option value="exhausted"${status === "exhausted" ? " selected" : ""}>已用尽</option>
          <option value="expired"${status === "expired" ? " selected" : ""}>已过期</option>
          <option value="revoked"${status === "revoked" ? " selected" : ""}>已撤销</option>
        </select>
        <input id="trial-pack-q" type="search" placeholder="用户昵称或编号" value="${esc(q)}" />
        <select id="trial-pack-template-filter" class="field">
          <option value="">全部模板</option>
          ${tplOptions}
        </select>
        <button type="button" class="btn sm btn-action" id="trial-pack-filter-btn">筛选</button>
        ${expiring ? `<span class="muted">正在看 3 天内到期</span>` : ""}
      </div>
      ${
        packsError
          ? `<table id="trial-pack-table" class="tbl" hidden></table>${errorPanel(packsError)}`
          : packTableHtml(items)
      }
      ${packsError ? "" : pagerHtml(Number(packData.total) || 0, offset, OFF_PACKS)}
    </section>
  `;

  ["trial-auto-grant", "trial-valid-days", "trial-talk-quota", "trial-photo-quota", "trial-cost-yuan", "trial-config-note"].forEach(
    (id) => document.getElementById(id)?.addEventListener("input", fillSummary)
  );
  document.getElementById("trial-auto-grant")?.addEventListener("change", fillSummary);
  document.getElementById("trial-config-save")?.addEventListener("click", async () => {
    try {
      const res = await api("/trial-pack-config", { method: "PUT", body: JSON.stringify(readConfigForm()) });
      const next = res.config || res;
      toast("默认规则已保存");
      const summary = document.getElementById("trial-config-summary");
      if (summary) summary.textContent = configSummaryText(next);
    } catch (e) {
      toast(e.message || "保存失败", false);
    }
  });

  const openCreate = () => openTemplateModal(api, reload);
  document.getElementById("trial-tpl-create-btn")?.addEventListener("click", openCreate);
  document.getElementById("trial-tpl-create-empty")?.addEventListener("click", openCreate);
  content.querySelectorAll("[data-tpl-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-tpl-edit");
      openTemplateModal(
        api,
        reload,
        templates.find((t) => String(t.id) === String(id))
      );
    });
  });
  content.querySelectorAll("[data-tpl-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-tpl-toggle");
      const enabled = btn.getAttribute("data-enabled") !== "1";
      try {
        await api(`/trial-pack-templates/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
        toast(enabled ? "已启用" : "已停用");
        reload();
      } catch (e) {
        toast(e.message || "更新失败", false);
      }
    });
  });
  content.querySelectorAll("[data-tpl-delete]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ok = await confirmAction({
        title: "删除模板",
        message: "删除后不能再按这个模板发放。已发出的体验包不受影响。确定删除？",
        okLabel: "删除",
      });
      if (!ok) return;
      try {
        await api(`/trial-pack-templates/${btn.getAttribute("data-tpl-delete")}`, { method: "DELETE" });
        toast("模板已删除");
        reload();
      } catch (e) {
        toast(e.message || "删除失败", false);
      }
    });
  });

  const openGrant = () => openGrantModal(api, reload, {});
  content.querySelectorAll("[data-open-grant]").forEach((btn) => btn.addEventListener("click", openGrant));
  bindPackActions(content, api, reload);
  document.getElementById("trial-pack-filter-btn")?.addEventListener("click", () => {
    sessionStorage.setItem(PACK_STATUS, document.getElementById("trial-pack-status-filter")?.value || "");
    sessionStorage.setItem(PACK_Q, document.getElementById("trial-pack-q")?.value.trim() || "");
    sessionStorage.setItem(PACK_TPL, document.getElementById("trial-pack-template-filter")?.value || "");
    sessionStorage.removeItem(PACK_EXPIRING);
    setPageOffset(OFF_PACKS, 0);
    reload();
  });
  bindPager(content, reload);
}
