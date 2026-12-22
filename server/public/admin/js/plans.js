/** 管理后台：档位数字（档位页）与用户行内换档（用户页）。 */
import { esc } from "./format.js";

const PLAN_LABEL = { daily: "日常", train: "勤练", own: "自用" };

function isoToLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function planSelectOptions(selected) {
  return ["daily", "train", "own"]
    .map(
      (p) =>
        `<option value="${p}"${p === selected ? " selected" : ""}>${PLAN_LABEL[p]}</option>`
    )
    .join("");
}

function planLimitsPanelHtml(limits) {
  const lim = limits || {};
  const d = lim.daily || {};
  const t = lim.train || {};
  return `
    <section class="panel plan-limits-panel">
      <h3 class="panel-title">档位数字</h3>
      <p class="muted panel-lead">自用不封顶，不在此改。保存后立即生效，不清今天已计用量。</p>
      <div class="plan-limits-grid">
        <label class="field"><span>日常每天能看几张</span><input id="limit-daily-photo" class="field" type="number" min="0" step="1" value="${esc(d.photoCap)}" /></label>
        <label class="field"><span>日常保存后还能重写几次</span><input id="limit-daily-rewrite" class="field" type="number" min="0" step="1" value="${esc(d.rewriteCap)}" /></label>
        <label class="field"><span>勤练每天能看几张</span><input id="limit-train-photo" class="field" type="number" min="0" step="1" value="${esc(t.photoCap)}" /></label>
        <label class="field"><span>勤练保存后还能重写几次</span><input id="limit-train-rewrite" class="field" type="number" min="0" step="1" value="${esc(t.rewriteCap)}" /></label>
      </div>
      <p id="plan-limits-error" class="error" hidden></p>
      <button type="button" id="plan-limits-save" class="btn sm primary">保存档位数字</button>
    </section>`;
}

export function userPlanCellHtml(item) {
  const plan = item.plan || "daily";
  const expVal = plan === "train" && item.expiresAt ? isoToLocalInput(item.expiresAt) : "";
  return `<td class="plan-cell">
    <div class="plan-row">
      <select class="field sm user-plan-select" data-user-id="${esc(item.id)}">${planSelectOptions(plan)}</select>
      <input class="field sm user-plan-exp" type="datetime-local" data-user-id="${esc(item.id)}" value="${esc(expVal)}"${plan !== "train" ? " hidden" : ""} placeholder="勤练结束" />
      <button type="button" class="btn sm ghost user-plan-save" data-user-id="${esc(item.id)}">保存档位</button>
    </div>
    <p class="error user-plan-error" data-user-id="${esc(item.id)}" hidden></p>
  </td>`;
}

export function mountUsersPlanUi(contentRoot, api) {
  contentRoot.querySelectorAll(".user-plan-select").forEach((sel) => {
    sel.addEventListener("change", () => {
      const uid = sel.getAttribute("data-user-id");
      const exp = contentRoot.querySelector(`.user-plan-exp[data-user-id="${uid}"]`);
      if (exp) exp.hidden = sel.value !== "train";
    });
  });
  contentRoot.querySelectorAll(".user-plan-save").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = btn.getAttribute("data-user-id");
      const sel = contentRoot.querySelector(`.user-plan-select[data-user-id="${uid}"]`);
      const exp = contentRoot.querySelector(`.user-plan-exp[data-user-id="${uid}"]`);
      const errEl = contentRoot.querySelector(`.user-plan-error[data-user-id="${uid}"]`);
      if (!sel) return;
      const plan = sel.value;
      let expiresAt = null;
      if (plan === "train" && exp && !exp.hidden && exp.value) {
        expiresAt = localInputToIso(exp.value);
      }
      btn.disabled = true;
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }
      try {
        await api(`/users/${uid}/plan`, {
          method: "PATCH",
          body: JSON.stringify({ plan, expiresAt }),
        });
        btn.textContent = "已保存";
        setTimeout(() => {
          btn.textContent = "保存档位";
        }, 1200);
      } catch (e) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = e.message || "保存失败";
        }
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function mountPlanLimitsForm(api) {
  const saveBtn = document.getElementById("plan-limits-save");
  const errEl = document.getElementById("plan-limits-error");
  if (!saveBtn) return;
  saveBtn.addEventListener("click", async () => {
    const readInt = (id) => {
      const el = document.getElementById(id);
      return el ? el.value.trim() : "";
    };
    const body = {
      daily: { photoCap: readInt("limit-daily-photo"), rewriteCap: readInt("limit-daily-rewrite") },
      train: { photoCap: readInt("limit-train-photo"), rewriteCap: readInt("limit-train-rewrite") },
    };
    saveBtn.disabled = true;
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = "";
    }
    try {
      const res = await api("/plan-limits", { method: "PATCH", body: JSON.stringify(body) });
      const next = res.limits || res;
      const set = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = String(v);
      };
      set("limit-daily-photo", next.daily.photoCap);
      set("limit-daily-rewrite", next.daily.rewriteCap);
      set("limit-train-photo", next.train.photoCap);
      set("limit-train-rewrite", next.train.rewriteCap);
      saveBtn.textContent = "已保存";
      setTimeout(() => {
        saveBtn.textContent = "保存档位数字";
      }, 1200);
    } catch (e) {
      if (errEl) {
        errEl.hidden = false;
        errEl.textContent = e.message || "保存失败";
      }
    } finally {
      saveBtn.disabled = false;
    }
  });
}

export async function renderPlans({ content, api }) {
  const limits = await api("/plan-limits");
  content.innerHTML = planLimitsPanelHtml(limits);
  mountPlanLimitsForm(api);
}
