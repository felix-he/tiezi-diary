/** 详情和分享以当前账号的正式日记版本为读取边界。 */
import { computed, ref, type Ref } from "vue";
import { detectIdentity } from "@/data/account-identity";
import { getCachedJournalDocument, refreshJournalDocuments } from "@/data/journal-records";
import { getUser } from "@/data/store";
import { ensureSession } from "@/services/auth";
import { isThreadId } from "@/services/journal";

/** 每次显示都核对服务器当前版本与删除状态。 */
export function useDiaryEntry(entryId: Ref<string>) {
  const account = ref(getUser());
  const switched = computed(() => {
    const signedIn = getUser();
    return signedIn ? detectIdentity(account.value, signedIn) === "switch" : Boolean(account.value);
  });
  const loading = ref(true);
  const requestFailed = ref(false);
  const verified = ref(false);
  const failed = computed(() => switched.value || requestFailed.value);
  const entry = computed(() => verified.value && !switched.value ? getCachedJournalDocument(entryId.value) : undefined);
  let request = 0;

  /** 只接受当前本地 ID 和最初账号对应的读取结果。 */
  async function loadEntry(retryLogin = false): Promise<void> {
    const sequence = ++request;
    const id = entryId.value;
    loading.value = true;
    verified.value = false;
    requestFailed.value = false;
    try {
      if (!id.startsWith("d-") || !isThreadId(id.slice(2))) return;
      await ensureSession();
      if (switched.value || sequence !== request) return;
      account.value = getUser();
      const ok = await refreshJournalDocuments(retryLogin);
      if (sequence !== request || id !== entryId.value || switched.value) return;
      verified.value = ok;
      requestFailed.value = !ok;
    } catch {
      if (sequence === request) requestFailed.value = true;
    } finally {
      if (sequence === request) loading.value = false;
    }
  }

  return { entry, loading, failed, loadEntry };
}
