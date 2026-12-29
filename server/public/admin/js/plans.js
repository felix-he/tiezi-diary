/** 管理后台档位数字表单，挂在运维页「档位限额」子页。 */
import { esc, yuanFromNanos, yuanInputValue } from "./format.js";
import { toast } from "./ui.js";

export function planLimitsPanelHtml(limits) {
  const lim = limits || {};
  const d = lim.daily || {};
  const t = lim.train || {};
  const cycleYuan =
    t.cycleCostCapNanos != null
      ? yuanFromNanos(t.cycleCostCapNanos)
      : t.cycleCostCapYuan != null
        ? String(yuanInputValue(t.cycleCostCapYuan))
        : "";
  return `
    <section class="panel plan-limits-panel">
      <h3 class="panel-title">档位数字</h3>
      <p class="muted panel-lead">自用不封顶，不在此改。日常档仍保留每天照片和重写上限，AI 对话另受体验包约束。保存后立即生效，不清今天已计用量。</p>
      <div class="plan-limit-groups">
        <fieldset class="plan-limit-group">
          <legend>日常</legend>
          <div class="plan-limits-grid">
            <label class="field"><span>每天能看几张照片</span><input id="limit-daily-photo" class="field" type="number" min="0" step="1" value="${esc(d.photoCap)}" /></label>
            <label class="field"><span>保存后还能重写几次</span><input id="limit-daily-rewrite" class="field" type="number" min="0" step="1" value="${esc(d.rewriteCap)}" /></label>
          </div>
        </fieldset>
        <fieldset class="plan-limit-group">
          <legend>勤练</legend>
          <div class="plan-limits-grid">
            <label class="field"><span>每天能看几张照片</span><input id="limit-train-photo" class="field" type="number" min="0" step="1" value="${esc(t.photoCap)}" /></label>
            <label class="field"><span>保存后还能重写几次</span><input id="limit-train-rewrite" class="field" type="number" min="0" step="1" value="${esc(t.rewriteCap)}" /></label>
            <label class="field"><span>每日模型对话上限（轮）</span><input id="limit-train-talk" class="field" type="number" min="0" step="1" value="${esc(t.talkCap)}" /></label>
            <label class="field"><span>30 天费用硬上限（元）</span><input id="limit-train-cycle-yuan" class="field" type="number" min="0" step="0.01" value="${esc(cycleYuan)}" /></label>
          </div>
        </fieldset>
      </div>
      <p id="plan-limits-error" class="error" hidden></p>
      <button type="button" id="plan-limits-save" class="btn sm primary">保存档位数字</button>
    </section>`;
}

export function mountPlanLimitsForm(api) {
  const saveBtn = document.getElementById("plan-limits-save");
  const errEl = document.getElementById("plan-limits-error");
  if (!saveBtn) return;
  saveBtn.addEventListener("click", async () => {
    const readVal = (id) => {
      const el = document.getElementById(id);
      return el ? el.value.trim() : "";
    };
    const body = {
      daily: { photoCap: readVal("limit-daily-photo"), rewriteCap: readVal("limit-daily-rewrite") },
      train: {
        photoCap: readVal("limit-train-photo"),
        rewriteCap: readVal("limit-train-rewrite"),
        talkCap: readVal("limit-train-talk"),
        cycleCostCapYuan: readVal("limit-train-cycle-yuan"),
      },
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
      set("limit-daily-photo", next.daily?.photoCap);
      set("limit-daily-rewrite", next.daily?.rewriteCap);
      set("limit-train-photo", next.train?.photoCap);
      set("limit-train-rewrite", next.train?.rewriteCap);
      set("limit-train-talk", next.train?.talkCap);
      if (next.train?.cycleCostCapNanos != null) {
        set("limit-train-cycle-yuan", yuanFromNanos(next.train.cycleCostCapNanos));
      } else if (next.train?.cycleCostCapYuan != null) {
        set("limit-train-cycle-yuan", yuanInputValue(next.train.cycleCostCapYuan));
      }
      toast("档位数字已保存");
    } catch (e) {
      if (errEl) {
        errEl.hidden = false;
        errEl.textContent = e.message || "保存失败";
      }
      toast(e.message || "保存失败", false);
    } finally {
      saveBtn.disabled = false;
    }
  });
}
