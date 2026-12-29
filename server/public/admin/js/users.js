/** 用户管理：搜索、权益筛选、换档、发放体验包与历史抽屉。 */
import { asItems, dash, esc, fmtTime, shanghaiInputToIso, toShanghaiInput, yuanText } from "./format.js";
import { openGrantModal, openPackHistory } from "./trial-packs.js";
import { bindPager, emptyPanel, loadList, pagerHtml, setPageOffset, toast } from "./ui.js";

const OFF_USERS = "tiezi_users_off";
const USER_Q = "tiezi_users_q";
const USER_ENT = "tiezi_users_ent";
const PLAN_LABEL = { daily: "日常", train: "勤练", own: "自用" };

function isoToLocalInput(iso) {
  return toShanghaiInput(iso);
}

function localInputToIso(val) {
  return shanghaiInputToIso(val);
}

function entitlementKind(it) {
  if (it.entitlementKind) return it.entitlementKind;
  if (it.plan === "own") return "own";
  if (it.plan === "train") return "train";
  if (it.trialPacks?.activeCount) return "trial";
  return "none";
}

function entitlementLabel(it) {
  if (it.entitlementLabel) return it.entitlementLabel;
  const kind = entitlementKind(it);
  if (kind === "own") return "自用";
  if (kind === "train") return "勤练";
  if (kind === "trial") return "体验包";
  return "无权益";
}

function entitlementPill(it) {
  const kind = entitlementKind(it);
  const cls = kind === "own" || kind === "train" ? "ok" : kind === "trial" ? "warn" : "";
  return `<span class="pill ${cls}">${esc(entitlementLabel(it))}</span>`;
}

function remainingText(it) {
  const q = it.remainingQuota;
  if (q && typeof q === "object") {
    const talks = q.talks ?? q.talk;
    const photos = q.photos ?? q.photo;
    const cost = q.costYuan ?? q.cost;
    if (talks == null && photos == null && cost == null) {
      return entitlementKind(it) === "own" ? "不封顶" : "—";
    }
    return `对话 ${dash(talks)} · 识图 ${dash(photos)} · ${yuanText(cost)}`;
  }
  const tp = it.trialPacks;
  if (tp && Number(tp.activeCount) > 0) {
    return `对话 ${dash(tp.talksRemaining)} · 识图 ${dash(tp.photosRemaining)}`;
  }
  return "—";
}

function planSelect(selected) {
  return ["daily", "train", "own"]
    .map((p) => `<option value="${p}"${p === selected ? " selected" : ""}>${PLAN_LABEL[p]}</option>`)
    .join("");
}

function userRow(it) {
  const plan = it.plan || "daily";
  const expVal = plan === "train" && it.expiresAt ? isoToLocalInput(it.expiresAt) : "";
  return `<tr>
    <td>${esc(it.nick)}</td>
    <td class="mono">${esc(it.openidMasked)}</td>
    <td class="mono">${esc(it.id)}</td>
    <td>${entitlementPill(it)}</td>
    <td>${esc(remainingText(it))}</td>
    <td class="nowrap">${esc(fmtTime(it.entitlementExpiresAt || it.expiresAt))}</td>
    <td class="num">${esc(dash(it.entryCount))}</td>
    <td class="num">${esc(it.aiCostYuan == null ? "—" : yuanText(it.aiCostYuan))}</td>
    <td class="plan-cell">
      <div class="plan-row">
        <div class="plan-row-main">
          <span class="plan-adjust-label">调整档位</span>
          <select class="field sm user-plan-select" aria-label="调整档位" data-user-id="${esc(it.id)}">${planSelect(plan)}</select>
          <button type="button" class="btn sm btn-action user-plan-save" data-user-id="${esc(it.id)}">保存档位</button>
        </div>
        <div class="plan-row-exp user-plan-exp-row" data-user-id="${esc(it.id)}"${plan !== "train" ? " hidden" : ""}>
          <span class="plan-adjust-label">到期时间</span>
          <input class="field sm user-plan-exp" type="datetime-local" aria-label="勤练到期时间" data-user-id="${esc(it.id)}" value="${esc(expVal)}" />
        </div>
        <div class="plan-row-actions">
          <button type="button" class="btn sm accent" data-user-grant="${esc(it.id)}" data-user-nick="${esc(it.nick || "铁子")}">发放体验包</button>
          <button type="button" class="btn sm btn-action" data-user-history="${esc(it.id)}" data-user-nick="${esc(it.nick || "铁子")}">体验包记录</button>
        </div>
      </div>
      <p class="error user-plan-error" data-user-id="${esc(it.id)}" hidden></p>
    </td>
  </tr>`;
}

function mountPlanUi(content, api) {
  content.querySelectorAll(".user-plan-select").forEach((sel) => {
    sel.addEventListener("change", () => {
      const uid = sel.getAttribute("data-user-id");
      const exp = content.querySelector(`.user-plan-exp[data-user-id="${uid}"]`);
      if (exp) exp.hidden = sel.value !== "train";
      const expRow = content.querySelector(`.user-plan-exp-row[data-user-id="${uid}"]`);
      if (expRow) expRow.hidden = sel.value !== "train";
    });
  });
  content.querySelectorAll(".user-plan-save").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = btn.getAttribute("data-user-id");
      const sel = content.querySelector(`.user-plan-select[data-user-id="${uid}"]`);
      const exp = content.querySelector(`.user-plan-exp[data-user-id="${uid}"]`);
      const errEl = content.querySelector(`.user-plan-error[data-user-id="${uid}"]`);
      if (!sel) return;
      const plan = sel.value;
      let expiresAt = null;
      if (plan === "train" && exp && !exp.hidden && exp.value) expiresAt = localInputToIso(exp.value);
      btn.disabled = true;
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }
      try {
        await api(`/users/${uid}/plan`, { method: "PATCH", body: JSON.stringify({ plan, expiresAt }) });
        toast("档位已保存");
      } catch (e) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = e.message || "保存失败";
        }
        toast(e.message || "保存失败", false);
      } finally {
        btn.disabled = false;
      }
    });
  });
}

/** 用户列表。缺新权益字段时按旧档位和体验包汇总降级展示。 */
export async function renderUsers({ content, api, reload }) {
  const q = sessionStorage.getItem(USER_Q) || "";
  const entitlement = sessionStorage.getItem(USER_ENT) || "all";
  const filters = { entitlement };
  if (q) filters.q = q;
  const { data, offset } = await loadList(api, "/users", OFF_USERS, filters);
  const items = asItems(data);
  const cards = data.cards || {};
  const chips = [
    ["all", "全部"],
    ["own", "自用"],
    ["train", "勤练"],
    ["trial", "体验包"],
    ["none", "无权益"],
  ];
  content.innerHTML = `
    <section class="cards">
      <article class="card"><div class="label">总用户</div><div class="value">${esc(dash(cards.total))}</div></article>
      <article class="card"><div class="label">近 7 天新增</div><div class="value">${esc(dash(cards.new7))}</div></article>
      <article class="card"><div class="label">近 30 天活跃</div><div class="value">${esc(dash(cards.active30))}</div></article>
    </section>
    <div class="toolbar">
      <input id="user-q" type="search" placeholder="昵称、编号或微信标识" value="${esc(q)}" />
      <button type="button" class="btn sm btn-action" id="user-search-btn">搜索</button>
      <div id="user-entitlement-filter" class="toolbar">
        ${chips
          .map(
            ([v, label]) =>
              `<button class="chip ${entitlement === v ? "on" : ""}" type="button" data-ent="${v}">${label}</button>`
          )
          .join("")}
      </div>
    </div>
    <section class="panel">
      ${
        items.length
          ? `<div class="table-wrap"><table class="tbl tbl-users">
              <thead><tr>
                <th>昵称</th><th>微信标识</th><th>用户编号</th><th>当前权益</th><th>剩余额度</th>
                <th>到期时间</th><th class="num">日记</th><th class="num">累计AI成本</th><th>操作</th>
              </tr></thead>
              <tbody>${items.map(userRow).join("")}</tbody>
            </table></div>`
          : emptyPanel("没有符合条件的用户", `<button type="button" class="btn sm ghost" id="user-clear-empty">清空筛选</button>`)
      }
      ${pagerHtml(data.total || 0, offset, OFF_USERS)}
    </section>
  `;
  const applySearch = () => {
    sessionStorage.setItem(USER_Q, document.getElementById("user-q")?.value.trim() || "");
    setPageOffset(OFF_USERS, 0);
    reload();
  };
  document.getElementById("user-search-btn")?.addEventListener("click", applySearch);
  document.getElementById("user-q")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") applySearch();
  });
  document.getElementById("user-clear-empty")?.addEventListener("click", () => {
    sessionStorage.removeItem(USER_Q);
    sessionStorage.setItem(USER_ENT, "all");
    setPageOffset(OFF_USERS, 0);
    reload();
  });
  content.querySelectorAll("#user-entitlement-filter [data-ent]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem(USER_ENT, btn.getAttribute("data-ent") || "all");
      setPageOffset(OFF_USERS, 0);
      reload();
    });
  });
  content.querySelectorAll("[data-user-grant]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openGrantModal(api, reload, {
        userId: btn.getAttribute("data-user-grant"),
        nick: btn.getAttribute("data-user-nick"),
        lockUser: true,
      });
    });
  });
  content.querySelectorAll("[data-user-history]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openPackHistory(api, reload, btn.getAttribute("data-user-history"), btn.getAttribute("data-user-nick"));
    });
  });
  mountPlanUi(content, api);
  bindPager(content, reload);
}
