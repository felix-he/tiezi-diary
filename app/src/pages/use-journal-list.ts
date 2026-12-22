/** 阅读页统一提供日记加载、重试和诊断状态。 */
import { ref } from "vue";
import { refreshJournalDocuments } from "@/data/journal-records";
import type { ScreenQueryState } from "./screen-query-state";

/** 在读到完整服务端列表前保留加载提示，避免把请求失败当成无记录。 */
export function useJournalList() {
  const state = ref<ScreenQueryState | null>("loading");
  let load = 0;
  /** 序列限制迟到的请求结果只能更新当前一次加载。 */
  async function reload(retry = false): Promise<void> {
    const attempt = ++load;
    state.value = "loading";
    const ok = await refreshJournalDocuments(retry);
    if (attempt === load) state.value = ok ? null : "error";
  }
  return { state, reload };
}
