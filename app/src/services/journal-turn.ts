/** 微信和 H5 的流式传输共用同一个按行解析器，只以终态作为成功依据。 */
import { ApiError, apiUrl, getToken, isRecord, setOffline } from "./api";
import { isJournalTurnResult, type JournalTurnResult } from "./journal";
import { Utf8ChunkDecoder } from "./utf8-chunk";

export type Turn = {
  threadId: string;
  operationId: string;
  content: string;
  photoRefs: string[];
  expectedRevision: number;
  draftRevision: number;
};

/** 按原始请求绑定终态，忽略进度分片中的不完整 JSON。 */
export function journalStream(input: Turn, onDelta: (text: string) => void) {
  let tail = "";
  let result: JournalTurnResult | undefined;
  let failure: Record<string, unknown> | undefined;

  /** 逐行交付已完成的增量和唯一的终态回执。 */
  function push(text: string) {
    const lines = (tail + text).split("\n");
    tail = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let row: unknown;
      try { row = JSON.parse(line); } catch { continue; }
      if (!isRecord(row)) continue;
      if (row.type === "delta" && typeof row.text === "string") onDelta(row.text);
      if (row.type === "error" || row.error) failure = row;
      if (isJournalTurnResult(row)) result = row;
    }
  }

  /** HTTP 成功但缺少回执时保留原操作号，防止重复入册。 */
  function finish(status: number): JournalTurnResult {
    push("\n");
    if (failure || status < 200 || status >= 300) {
      throw new ApiError(typeof failure?.status === "number" ? failure.status : status,
        typeof failure?.message === "string" ? failure.message : "铁子暂时没接上",
        String(failure?.error || failure?.code || "turn_failed"), failure);
    }
    if (!result || result.messages.length !== 2 ||
        result.messages[0].role !== "user" || result.messages[1].role !== "assistant" ||
        result.messages[0].id >= result.messages[1].id ||
        !result.messages.every((m) => m.threadId === input.threadId && m.operationId === input.operationId) ||
        (result.document && result.document.threadId !== input.threadId)) {
      throw new ApiError(0, "回复未收全，可以重试", "incomplete_turn");
    }
    return result;
  }
  return { push, finish };
}

/** H5 用 XHR 读取累积文本，微信只解码新增的二进制分片。 */
export function postJournalTurn(input: Turn, onDelta: (text: string) => void): Promise<JournalTurnResult> {
  const token = getToken();
  const header = { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/x-ndjson" };
  const url = apiUrl("/api/journal/turn");
  const stream = journalStream(input, onDelta);
  return new Promise((resolve, reject) => {
    /** 网络失败只改变原账号的在线状态。 */
    function fail() {
      setOffline(true, token);
      reject(new ApiError(0, "网络中断，请重试", "network"));
    }
    /** 完成时验证状态码和已提交的消息。 */
    function complete(status: number) {
      setOffline(status === 401, token);
      try { resolve(stream.finish(status)); } catch (error) { reject(error); }
    }

    // #ifdef H5
    if (typeof XMLHttpRequest !== "undefined") {
      const request = new XMLHttpRequest();
      let offset = 0;
      /** 进度事件不保证包含最后一段，结束时再取剩余文本。 */
      function consume() {
        stream.push(request.responseText.slice(offset));
        offset = request.responseText.length;
      }
      request.open("POST", url);
      for (const [key, value] of Object.entries(header)) request.setRequestHeader(key, value);
      request.timeout = 120000;
      request.onprogress = consume;
      request.onload = () => { consume(); complete(request.status); };
      request.onerror = request.ontimeout = request.onabort = fail;
      request.send(JSON.stringify(input));
      return;
    }
    // #endif
    const decoder = new Utf8ChunkDecoder();
    let chunked = false;
    const task = uni.request({
      url, header, method: "POST", data: input, enableChunked: true, dataType: "text",
      responseType: "arraybuffer", timeout: 120000,
      success: (res) => {
        if (!chunked) stream.push(decoder.push(res.data));
        stream.push(decoder.finish());
        complete(res.statusCode);
      },
      fail,
    }) as UniApp.RequestTask & { onChunkReceived?: (fn: (res: { data: ArrayBuffer }) => void) => void };
    task?.onChunkReceived?.(({ data }) => {
      chunked = true;
      stream.push(decoder.push(data));
    });
  });
}
