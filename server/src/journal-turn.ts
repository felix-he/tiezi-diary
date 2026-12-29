/** 一轮先计费预检，再保存用户原话并调用模型，最后事务提交铁子回复及可选日记。 */
import { getDb } from "./db";
import { config } from "./config";
import { durationFields, logEvent, sanitizeError, SLOW_TURN_MS } from "./logger";
import { assertAndConsumePhotos } from "./plan-service";
import { billingGateway, PlanLimitError, type UsageReservation } from "./billing";
import { deepSeekJournalModel, type JournalModel, type JournalModelResult, type JournalTokenUsage } from "./journal-model";
import type { JournalSnapshot } from "./markdown-diary";
import { journalMemoryContext } from "./journal-memory";
import { journalHistory, journalModelMessages } from "./journal-context";
import { normalizePenStyle } from "./pen-style";
import {
  canReuseJournalDocument, claimJournalPhotos, findJournalUserMessage, insertJournalMessage, JournalError, previewJournalPhotos, type JournalFailReason, journalSnapshot, journalState,
  journalTurnInput, publishJournalSnapshot, putJournalDraft, readJournalOperation, writeJournalOperation,
  type JournalChatMessage, type JournalDocument, type JournalDraft, type Operation, type Versions,
} from "./journal-service";

type TurnInput = ReturnType<typeof journalTurnInput>;
type TurnResult = { messages: JournalChatMessage[]; draft: JournalDraft | null; document?: JournalDocument };
type TurnStart = {
  state: ReturnType<typeof journalState>;
  message: JournalChatMessage;
  hash: string;
  reservation: UsageReservation;
};
type Start = { replay: TurnResult } | TurnStart;
const runningThreads = new Set<string>();
const DRAFT_UPDATED_FALLBACK = "日记草稿已更新。";
const NO_NEW_DRAFT_REPLY = "这轮没有整理出新的日记内容。";

/** 草稿正文与引用未变时，不得向用户暗示已更新。 */
function draftContentChanged(prior: JournalDraft | null, proposed: JournalSnapshot): boolean {
  if (!prior) return true;
  return JSON.stringify(journalSnapshot(prior)) !== JSON.stringify(proposed);
}

function replyClaimsDraftUpdated(reply: string): boolean {
  return /日记草稿已更新|草稿(已经|已)?更新/.test(reply);
}

function resolveTurnReply(output: JournalModelResult, draftWritten: boolean, document?: JournalDocument,
  notice?: string, save = false): string {
  const trimmed = output.reply.trim();
  if (document) return "已收进训练册。";
  if (notice) return notice;
  if (save && !document) return trimmed || "这轮没有整理出可保存的更新。";
  if (!trimmed) return draftWritten ? DRAFT_UPDATED_FALLBACK : NO_NEW_DRAFT_REPLY;
  if (!draftWritten && replyClaimsDraftUpdated(trimmed)) return NO_NEW_DRAFT_REPLY;
  return trimmed;
}

/** 已完成操作直接重放回执，不占用额度也不再次计费。 */
function replayCompletedTurn(input: TurnInput): TurnResult | undefined {
  return getDb().transaction(() => {
    const op = readJournalOperation(input, { kind: "turn", ...input });
    if (op.row?.result_json) return JSON.parse(op.row.result_json) as TurnResult;
    return undefined;
  });
}

/** 预检通过后扣照片额度并保存用户原话；失败重试不重复扣照片。 */
function startJournalTurn(input: TurnInput, reservation: UsageReservation): Exclude<Start, { replay: TurnResult }> {
  return getDb().transaction(() => {
    const op = readJournalOperation(input, { kind: "turn", ...input });
    if (op.row?.result_json) {
      throw new JournalError(409, "操作 ID 已用于另一项请求");
    }
    const state = journalState(input, input);
    const prior = findJournalUserMessage(input);
    if (prior) {
      return { state, message: prior, hash: op.hash, reservation };
    }
    const photoCount = claimJournalPhotos(input, input.photoRefs);
    assertAndConsumePhotos(input.userId, photoCount);
    const message = insertJournalMessage(input, "user", input.content, input.photoRefs);
    writeJournalOperation(input, op.hash);
    return { state, message, hash: op.hash, reservation };
  });
}

/** 版本校验、草稿或正式保存、助手消息与回执同时提交。 */
function finishJournalTurn(input: TurnInput, start: Exclude<Start, { replay: TurnResult }>, output: JournalModelResult): TurnResult {
  return getDb().transaction(() => {
    readJournalOperation(input, { kind: "turn", ...input });
    const state = journalState(input, input);
    let draft = state.draft;
    let document: JournalDocument | undefined;
    let proposed;
    try { proposed = output.draft ? journalSnapshot(output.draft) : undefined; }
    catch {
      throw new JournalError(502, "铁子生成的草稿未通过检查，请重试", { failReason: "draft_invalid" });
    }
    const save = output.save === true;
    let draftWritten = false;
    const proposedChangesDraft = proposed ? draftContentChanged(state.draft, proposed) : false;
    let notice: string | undefined;
    if (save) {
      const visibleDocument = state.document && canReuseJournalDocument(state.document) ? state.document : undefined;
      const target = proposed ?? state.draft ?? visibleDocument;
      if (!target) notice = "还没有可以保存的日记草稿。";
      else if (!proposed && !state.draft && state.document) document = visibleDocument;
      else {
        try {
          document = publishJournalSnapshot(input, journalSnapshot(target), state.document, Boolean(proposed || state.draft?.modelWritten));
        } catch (error) {
          if (!(error instanceof PlanLimitError)) throw error;
          notice = error.message;
          if (proposed && proposedChangesDraft) {
            draft = putJournalDraft(input, proposed, input);
            draftWritten = true;
          }
        }
      }
      if (document) draft = null;
    } else if (proposed && proposedChangesDraft) {
      draft = putJournalDraft(input, proposed, input);
      draftWritten = true;
    }
    const reply = resolveTurnReply(output, draftWritten, document, notice, save);
    const response = {
      messages: [start.message, insertJournalMessage(input, "assistant", reply, [])], draft,
      ...(document ? { document } : {}),
    };
    writeJournalOperation(input, start.hash, response);
    return response;
  });
}

/** 模型超时与中途流失败分开记，便于对照用户侧的通用失败文案。 */
function turnFailStage(error: unknown, streamed: boolean): "timeout" | "stream" | "model" {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  return streamed ? "stream" : "model";
}

/** 从错误上的显式码推导 failReason，不按用户可见文案匹配。 */
function turnFailReason(error: unknown, streamed: boolean): JournalFailReason {
  if (error instanceof JournalError && error.failReason) return error.failReason;
  const tagged = error as { failReason?: JournalFailReason };
  if (tagged.failReason) return tagged.failReason;
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  return streamed ? "stream" : "provider";
}

/** 模型成功返回后、持久化前的结果标记。 */
function outputOutcomeFlags(output: JournalModelResult): { hadReply: boolean; hadDraft: boolean; hadSave: boolean } {
  return {
    hadReply: Boolean(output.reply.trim()),
    hadDraft: Boolean(output.draft),
    hadSave: output.save === true,
  };
}

/** 模型层附带的回合结果标记，用于失败日志。 */
function turnFailFlags(error: unknown): { hadReply?: boolean; hadDraft?: boolean; hadSave?: boolean } {
  const fromJournal = error instanceof JournalError
    ? { hadReply: error.hadReply, hadDraft: error.hadDraft, hadSave: error.hadSave }
    : {};
  const raw = error as { hadReply?: boolean; hadDraft?: boolean; hadSave?: boolean };
  return {
    ...(typeof fromJournal.hadReply === "boolean" ? { hadReply: fromJournal.hadReply } : {}),
    ...(typeof fromJournal.hadDraft === "boolean" ? { hadDraft: fromJournal.hadDraft } : {}),
    ...(typeof fromJournal.hadSave === "boolean" ? { hadSave: fromJournal.hadSave } : {}),
    ...(typeof raw.hadReply === "boolean" && fromJournal.hadReply === undefined ? { hadReply: raw.hadReply } : {}),
    ...(typeof raw.hadDraft === "boolean" && fromJournal.hadDraft === undefined ? { hadDraft: raw.hadDraft } : {}),
    ...(typeof raw.hadSave === "boolean" && fromJournal.hadSave === undefined ? { hadSave: raw.hadSave } : {}),
  };
}

/** 失败对象上若已有数值用量则带入失败日志与结算，不转发其它字段。 */
function usageFromError(error: unknown): JournalTokenUsage | undefined {
  if (!error || typeof error !== "object" || !("usage" in error)) return undefined;
  const raw = (error as { usage?: JournalTokenUsage }).usage;
  if (!raw || typeof raw !== "object") return undefined;
  const nestedCached = (raw as JournalTokenUsage & { inputTokenDetails?: { cacheReadTokens?: number } })
    .inputTokenDetails?.cacheReadTokens;
  const usage: JournalTokenUsage = {
    inputTokens: raw.inputTokens,
    outputTokens: raw.outputTokens,
    totalTokens: raw.totalTokens,
  };
  if (typeof raw.cachedInputTokens === "number") usage.cachedInputTokens = raw.cachedInputTokens;
  else if (typeof nestedCached === "number") usage.cachedInputTokens = nestedCached;
  return [usage.inputTokens, usage.cachedInputTokens, usage.outputTokens, usage.totalTokens].some(
    (value) => typeof value === "number"
  )
    ? usage
    : undefined;
}

/** 结算账本失败只记日志，不让已完成的回合变成客户端错误；残留 pending 由下次预约按 abandoned 结算。 */
function settleChargeSafely(
  reservationId: number,
  usage: JournalTokenUsage | undefined,
  outcome: string,
  imageCount: number
): boolean {
  try {
    return billingGateway.settleUsage({
      reservationId,
      actualUsage: usage ? { ...usage, imageCount } : { imageCount },
      status: outcome,
    });
  } catch (error) {
    logEvent("error", "journal_charge_settle_fail", { error: sanitizeError(error) });
    return false;
  }
}

/** 模型调用前失败时回滚预约并释放用户锁。 */
function releaseChargeSafely(reservationId: number): void {
  try {
    billingGateway.releaseUsage({ reservationId });
  } catch (error) {
    logEvent("error", "journal_charge_release_fail", { error: sanitizeError(error) });
  }
}

/** 事务提交后再记草稿和日记写入，避免回滚后留下成功事件。 */
function logTurnPersist(input: TurnInput, start: Exclude<Start, { replay: TurnResult }>, result: TurnResult): void {
  const base = { uid: input.userId, threadId: input.threadId };
  if (result.document && result.document.revision !== (start.state.document?.revision ?? 0)) {
    logEvent("info", start.state.document ? "journal_document_update" : "journal_document_create", {
      ...base, documentId: result.document.id, revision: result.document.revision,
    });
  }
  if (result.draft && result.draft.revision !== (start.state.draft?.revision ?? 0)) {
    logEvent("info", start.state.draft ? "journal_draft_update" : "journal_draft_create", {
      ...base, revision: result.draft.revision,
    });
  }
  if (start.state.draft && !result.draft) logEvent("info", "journal_draft_delete", base);
}

/** 保留原话供重试，模型失败或版本冲突时没有半次发布。 */
export async function runJournalTurn(
  input: TurnInput,
  model: JournalModel = deepSeekJournalModel,
  delta?: (text: string) => void,
  requestId?: string,
): Promise<TurnResult> {
  const key = JSON.stringify([input.userId, input.threadId]);
  if (runningThreads.has(key)) throw new JournalError(409, "铁子正在回复这段会话，请稍后重试");
  runningThreads.add(key);
  const started = Date.now();
  let streamed = false;
  let charge: UsageReservation | undefined;
  let settled = false;
  let modelInvoked = false;
  let failureUsage: JournalTokenUsage | undefined;
  try {
    const replay = replayCompletedTurn(input);
    if (replay) return replay;
    const prior = findJournalUserMessage(input);
    const isRetry = Boolean(prior);
    const quotaImageCount = isRetry ? 0 : previewJournalPhotos(input, input.photoRefs);
    charge = billingGateway.authorizeUsage({
      userId: input.userId,
      action: input.photoRefs.length ? "photo" : "talk",
      imageCount: input.photoRefs.length,
      estimatedTextChars: input.content.length,
      turnId: input.operationId,
      threadId: input.threadId,
      quotaImageCount,
      isRetry,
    });
    let start: Exclude<Start, { replay: TurnResult }>;
    try {
      start = startJournalTurn(input, charge);
    } catch (error) {
      releaseChargeSafely(charge.reservationId);
      settled = true;
      throw error;
    }
    logEvent("info", "journal_turn_start", {
      uid: input.userId, threadId: input.threadId, model: config.deepseekModel,
      ...(requestId ? { requestId } : {}),
    });
    const workingDocument = start.state.document && canReuseJournalDocument(start.state.document) ? start.state.document : undefined;
    const messages = journalModelMessages(input, start.message.id);
    const user = getDb().prepare("SELECT pen_style FROM users WHERE id=?").get(input.userId);
    const writingStyle = normalizePenStyle(user?.pen_style);
    const memory = journalMemoryContext(input.userId, input.threadId);
    let output: JournalModelResult;
    try {
      modelInvoked = true;
      output = await model({ userId: input.userId, messages, draft: start.state.draft, document: workingDocument,
        memory, history: journalHistory(input), writingStyle }, (text) => {
        streamed = true;
        delta?.(text);
      });
    } catch (error) {
      const usage = usageFromError(error);
      failureUsage = usage;
      logEvent("error", "journal_turn_fail", {
        uid: input.userId, threadId: input.threadId, model: config.deepseekModel,
        ...(requestId ? { requestId } : {}),
        failStage: turnFailStage(error, streamed),
        failReason: turnFailReason(error, streamed),
        ...turnFailFlags(error),
        error: sanitizeError(error),
        ...(usage ? { usage } : {}),
        ...durationFields(Date.now() - started, SLOW_TURN_MS),
      });
      if (error instanceof JournalError) throw error;
      throw new JournalError(502, "铁子暂时无法回复，原话已保留，请重试");
    }
    try {
      const result = finishJournalTurn(input, start, output);
      logTurnPersist(input, start, result);
      settled = settleChargeSafely(charge.reservationId, output.usage, "ok", input.photoRefs.length);
      logEvent("info", "journal_turn_complete", {
        uid: input.userId, threadId: input.threadId, model: config.deepseekModel,
        ...(requestId ? { requestId } : {}),
        ...(output.usage ? { usage: output.usage } : {}),
        ...durationFields(Date.now() - started, SLOW_TURN_MS),
      });
      return result;
    } catch (error) {
      failureUsage = failureUsage ?? usageFromError(error) ?? output.usage;
      logEvent("error", "journal_turn_fail", {
        uid: input.userId, threadId: input.threadId, model: config.deepseekModel,
        ...(requestId ? { requestId } : {}),
        failStage: "persist",
        failReason: error instanceof JournalError && error.failReason ? error.failReason : "persist",
        ...outputOutcomeFlags(output),
        ...turnFailFlags(error),
        error: sanitizeError(error),
        ...durationFields(Date.now() - started, SLOW_TURN_MS),
      });
      if (!(error instanceof JournalError) && !(error instanceof PlanLimitError)) {
        logEvent("error", "journal_storage_fail", { uid: input.userId, threadId: input.threadId, error: sanitizeError(error) });
      }
      throw error;
    }
  } catch (error) {
    if (charge && !settled) {
      if (!modelInvoked) {
        releaseChargeSafely(charge.reservationId);
      } else {
        const outcome =
          error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
            ? "timeout"
            : "fail";
        settleChargeSafely(
          charge.reservationId,
          failureUsage ?? usageFromError(error),
          outcome,
          input.photoRefs.length
        );
      }
    }
    throw error;
  } finally {
    runningThreads.delete(key);
  }
}
