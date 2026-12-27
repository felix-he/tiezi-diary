/** 一轮先保存用户原话，再调用模型，最后事务提交铁子回复及可选日记。 */
import { getDb } from "./db";
import { config } from "./config";
import { durationFields, logEvent, sanitizeError, SLOW_TURN_MS } from "./logger";
import { assertAndConsumePhotos, PlanLimitError } from "./plan-service";
import { deepSeekJournalModel, type JournalModel, type JournalModelResult, type JournalTokenUsage } from "./journal-model";
import { journalMemoryContext } from "./journal-memory";
import { journalHistory, journalModelMessages } from "./journal-context";
import { normalizePenStyle } from "./pen-style";
import {
  canReuseJournalDocument, claimJournalPhotos, findJournalUserMessage, insertJournalMessage, JournalError, journalSnapshot, journalState,
  journalTurnInput, publishJournalSnapshot, putJournalDraft, readJournalOperation, writeJournalOperation,
  type JournalChatMessage, type JournalDocument, type JournalDraft, type Operation, type Versions,
} from "./journal-service";

type TurnInput = ReturnType<typeof journalTurnInput>;
type TurnResult = { messages: JournalChatMessage[]; draft: JournalDraft | null; document?: JournalDocument };
type Start = { replay: TurnResult } | { state: ReturnType<typeof journalState>; message: JournalChatMessage; hash: string };
const runningThreads = new Set<string>();

/** 消息与重试指纹同时入库，重复操作沿用已保存原话及计次。 */
function startJournalTurn(input: TurnInput): Start {
  return getDb().transaction(() => {
    const op = readJournalOperation(input, { kind: "turn", ...input });
    if (op.row?.result_json) return { replay: JSON.parse(op.row.result_json) };
    const state = journalState(input, input);
    const prior = findJournalUserMessage(input);
    if (prior) return { state, message: prior, hash: op.hash };
    const photoCount = claimJournalPhotos(input, input.photoRefs);
    assertAndConsumePhotos(input.userId, photoCount);
    const message = insertJournalMessage(input, "user", input.content, input.photoRefs);
    writeJournalOperation(input, op.hash);
    return { state, message, hash: op.hash };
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
    catch { throw new JournalError(502, "铁子生成的草稿未通过检查，请重试"); }
    const save = output.save === true;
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
          if (proposed) draft = putJournalDraft(input, proposed, input);
        }
      }
      if (document) draft = null;
    } else if (proposed) {
      draft = putJournalDraft(input, proposed, input);
    }
    let reply = output.reply.trim() || "日记草稿已更新。";
    if (document) reply = "已收进训练册。";
    else if (notice) reply = notice;
    else if (save && !document) reply = notice ?? (output.reply.trim() || "这轮没有整理出可保存的更新。");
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

/** 失败对象上若已有数值用量则带入失败日志，不转发其它字段。 */
function usageFromError(error: unknown): JournalTokenUsage | undefined {
  if (!error || typeof error !== "object" || !("usage" in error)) return undefined;
  const raw = (error as { usage?: JournalTokenUsage }).usage;
  if (!raw || typeof raw !== "object") return undefined;
  const usage = { inputTokens: raw.inputTokens, outputTokens: raw.outputTokens, totalTokens: raw.totalTokens };
  return [usage.inputTokens, usage.outputTokens, usage.totalTokens].some((value) => typeof value === "number") ? usage : undefined;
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
export async function runJournalTurn(input: TurnInput, model: JournalModel = deepSeekJournalModel, delta?: (text: string) => void): Promise<TurnResult> {
  const key = JSON.stringify([input.userId, input.threadId]);
  if (runningThreads.has(key)) throw new JournalError(409, "铁子正在回复这段会话，请稍后重试");
  runningThreads.add(key);
  const started = Date.now();
  let streamed = false;
  try {
    const start = startJournalTurn(input);
    if ("replay" in start) return start.replay;
    logEvent("info", "journal_turn_start", { uid: input.userId, threadId: input.threadId, model: config.deepseekModel });
    const workingDocument = start.state.document && canReuseJournalDocument(start.state.document) ? start.state.document : undefined;
    const messages = journalModelMessages(input, start.message.id);
    const user = getDb().prepare("SELECT pen_style FROM users WHERE id=?").get(input.userId);
    const writingStyle = normalizePenStyle(user?.pen_style);
    const memory = journalMemoryContext(input.userId, input.threadId);
    let output: JournalModelResult;
    try {
      output = await model({ userId: input.userId, messages, draft: start.state.draft, document: workingDocument,
        memory, history: journalHistory(input), writingStyle }, (text) => {
        streamed = true;
        delta?.(text);
      });
    } catch (error) {
      const usage = usageFromError(error);
      logEvent("error", "journal_turn_fail", {
        uid: input.userId, threadId: input.threadId, model: config.deepseekModel,
        failStage: turnFailStage(error, streamed), error: sanitizeError(error),
        ...(usage ? { usage } : {}),
        ...durationFields(Date.now() - started, SLOW_TURN_MS),
      });
      if (error instanceof JournalError) throw error;
      throw new JournalError(502, "铁子暂时无法回复，原话已保留，请重试");
    }
    try {
      const result = finishJournalTurn(input, start, output);
      logTurnPersist(input, start, result);
      logEvent("info", "journal_turn_complete", {
        uid: input.userId, threadId: input.threadId, model: config.deepseekModel,
        ...(output.usage ? { usage: output.usage } : {}),
        ...durationFields(Date.now() - started, SLOW_TURN_MS),
      });
      return result;
    } catch (error) {
      logEvent("error", "journal_turn_fail", {
        uid: input.userId, threadId: input.threadId, model: config.deepseekModel, failStage: "persist",
        error: sanitizeError(error), ...durationFields(Date.now() - started, SLOW_TURN_MS),
      });
      if (!(error instanceof JournalError) && !(error instanceof PlanLimitError)) {
        logEvent("error", "journal_storage_fail", { uid: input.userId, threadId: input.threadId, error: sanitizeError(error) });
      }
      throw error;
    }
  } finally {
    runningThreads.delete(key);
  }
}
