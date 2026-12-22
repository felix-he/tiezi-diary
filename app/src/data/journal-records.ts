/** 当前登录会话的正式日记快照，以完整服务端列表同步更新和删除。 */
import { shallowRef, watch } from "vue";
import { getToken } from "@/services/api";
import { ensureSession, refreshSessionIfNeeded } from "@/services/auth";
import { getJournalDocuments, type JournalDocument } from "@/services/journal";
import { currentAccount, getUser } from "./store";
import { journalLocalId } from "@/domain/journal-view";

const snapshot = shallowRef<{ account: string; token: string; records: readonly JournalDocument[] }>();
let generation = 0;
let inFlight: { account: string; token: string; generation: number; read: Promise<boolean> } | undefined;
watch(currentAccount, () => { snapshot.value = undefined; generation++; }, { flush: "sync" });

/** 缓存随登录会话隔离，资料读取失败不会显示其他账号内容。 */
export function listJournalDocuments(): readonly JournalDocument[] {
  const list = snapshot.value;
  return list && list.account === currentAccount() && list.token === getToken() ? list.records : [];
}

/** 页面只按上海业务日的本地 ID 查找正式日记。 */
export function getCachedJournalDocument(localId: string): JournalDocument | undefined {
  return listJournalDocuments().find((document) => journalLocalId(document.threadId) === localId);
}

/** 新版本写回时，正在路上的列表不能覆盖已确认的保存回执。 */
export function acceptJournalDocument(document: JournalDocument, account: string, token: string): void {
  if (!token || account !== currentAccount() || token !== getToken() || String(document.userId) !== getUser()?.userId) return;
  const records = listJournalDocuments();
  const previous = getCachedJournalDocument(journalLocalId(document.threadId));
  if (previous && (previous.id > document.id || (previous.id === document.id && previous.revision >= document.revision))) return;
  generation++;
  snapshot.value = { account, token, records: [document, ...records.filter((entry) => entry.threadId !== document.threadId)] };
}

/** 删除回执立即移走该版本，直到重读当前账号的完整列表。 */
export function forgetJournalDocument(document: JournalDocument, account: string, token: string): void {
  if (!token || account !== currentAccount() || token !== getToken()) return;
  generation++;
  snapshot.value = { account, token, records: listJournalDocuments().filter((entry) => entry.id !== document.id) };
}

/** 由启动和阅读页共用在途列表，显式重试允许重新建立登录会话。 */
export async function refreshJournalDocuments(retryLogin = false): Promise<boolean> {
  try {
    await ensureSession();
    if (retryLogin && !(await refreshSessionIfNeeded())) return false;
    const account = currentAccount();
    const token = getToken();
    if (!account || !token) return false;
    const started = generation;
    if (inFlight?.account === account && inFlight.token === token && inFlight.generation === started) return inFlight.read;
    const uid = getUser()?.userId;
    const read = getJournalDocuments().then((records) => {
      if (currentAccount() !== account || getToken() !== token ||
          records.some((document) => String(document.userId) !== uid) ||
          new Set(records.map((document) => document.threadId)).size !== records.length) return false;
      if (started !== generation) return refreshJournalDocuments();
      snapshot.value = { account, token, records };
      return true;
    }).catch(() => false).finally(() => { if (inFlight?.read === read) inFlight = undefined; });
    inFlight = { account, token, generation: started, read };
    return read;
  } catch {
    return false;
  }
}
