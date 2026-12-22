/** 聊天和日记的版本对比，以及跨请求恢复未完成的回合。 */
import type { JournalBody, JournalChatMessage, JournalDocument, JournalDraft, JournalWrite } from "@/services/journal";
import type { TalkEdit, TalkPending } from "./talk-storage";

export { TALK_MAX_PHOTOS } from "./talk-storage";
export const TALK_MARKDOWN_MAX = 100_000;

export type TalkRemote = {
  messages: JournalChatMessage[];
  draft: JournalDraft | null;
  document?: JournalDocument;
};

/** 版本号与服务端约定一致，无稿件时为 0。 */
export function talkVersions(remote: TalkRemote): Pick<JournalWrite, "expectedRevision" | "draftRevision"> {
  return { expectedRevision: remote.document?.revision ?? 0, draftRevision: remote.draft?.revision ?? 0 };
}

/** 发现其他设备写入后，保留本机正文并等待用户确认。 */
export function talkEditConflict(edit: TalkEdit | undefined, remote: TalkRemote): boolean {
  return Boolean(edit && (edit.expectedRevision !== (remote.document?.revision ?? 0) ||
    edit.draftRevision !== (remote.draft?.revision ?? 0) ||
    (remote.draft && remote.draft.baseRevision !== edit.expectedRevision)));
}

/** 以服务端已落库的助手回复识别丢失的流式回执。 */
export function completedTalkTurn(pending: TalkPending | undefined, messages: JournalChatMessage[]): boolean {
  return pending?.kind === "turn" &&
    messages.some((message) => message.operationId === pending.payload.operationId && message.role === "assistant");
}

/** 以所见草稿或日记为基础，按字段应用本机稿件。 */
export function talkBody(remote: TalkRemote, edit?: TalkEdit): JournalBody | undefined {
  const source = remote.draft ?? remote.document;
  if (!source && !edit) return;
  return {
    markdown: edit?.markdown ?? source?.markdown ?? "", title: edit?.title ?? source?.title,
    photoRefs: edit?.photoRefs ?? source?.photoRefs ?? [], sourceMessageIds: edit?.sourceMessageIds ?? source?.sourceMessageIds ?? [],
  };
}

/** 已排除的正式稿和已隐去原话只供回看，历史来源仍由服务端复核。 */
export function talkSourceExcluded(remote: TalkRemote, edit?: TalkEdit): boolean {
  if (!remote.draft && remote.document?.excluded) return true;
  const sources = talkBody(remote, edit)?.sourceMessageIds;
  return Boolean(sources?.length && remote.messages.some((item) => item.hidden && sources.includes(String(item.id))));
}

/** 本机稿借用新版基准时不恢复新版已移除的照片，也不抹掉原来的来源。 */
export function rebaseTalkEdit(edit: TalkEdit, remote: TalkRemote): TalkEdit {
  const current = talkBody(remote);
  const photoRefs = edit.photoRefs?.filter((ref) => current?.photoRefs.includes(ref)) ?? current?.photoRefs ?? [];
  const sourceMessageIds = [...new Set([...(edit.sourceMessageIds ?? []), ...(current?.sourceMessageIds ?? [])])];
  return { ...edit, ...talkVersions(remote), photoRefs, sourceMessageIds };
}

/** 只提交当前确认稿件，保留标题、正文和来源，附件移除独立于聊天。 */
export function talkWrite(date: string, operationId: string, remote: TalkRemote, edit?: TalkEdit): JournalWrite | undefined {
  const body = talkBody(remote, edit);
  if (!body?.markdown.trim() || talkSourceExcluded(remote, edit)) return;
  return { threadId: date, businessDate: date, operationId, ...talkVersions(remote), ...body };
}
