/** 只在当前会话和当前页面的引用仍有效时使用私有照片的本地路径。 */
import { shallowRef, watch } from "vue";
import { currentAccount } from "@/data/store";
import { getToken } from "@/services/api";
import { downloadJournalFile } from "@/services/journal";

/** 依次填充来自正式页面的照片，有序引用与已加载路径保持独立。 */
export function useJournalMedia(refs: () => readonly string[]) {
  const paths = shallowRef<Record<string, string>>({});
  const failed = shallowRef(false);
  watch(() => ({ refs: refs(), account: currentAccount(), token: getToken() }), async (scope, previous, cleanup) => {
    let active = true;
    cleanup(() => { active = false; });
    const allowed = [...new Set(scope.refs)].filter((ref) => /^[a-f0-9-]{36}$/.test(ref));
    const sameSession = scope.account === previous?.account && scope.token === previous?.token;
    paths.value = sameSession ? Object.fromEntries(allowed.filter((ref) => paths.value[ref]).map((ref) => [ref, paths.value[ref]])) : {};
    failed.value = false;
    if (!scope.token) return;
    for (let offset = 0; offset < allowed.length && active; offset += 4) {
      await Promise.all(allowed.slice(offset, offset + 4).filter((ref) => !paths.value[ref]).map(async (ref) => {
        try {
          const path = await downloadJournalFile(`media/${encodeURIComponent(ref)}`);
          if (active && getToken() === scope.token && currentAccount() === scope.account) paths.value = { ...paths.value, [ref]: path };
        } catch {
          if (active) failed.value = true;
        }
      }));
    }
  }, { immediate: true });
  return { paths, failed };
}
