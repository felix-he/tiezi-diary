/** 微信请求的分片字节适配与跨块 UTF-8 解码。每个请求独占一个解码器。 */
function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
  if (left.byteLength === 0) return right;
  if (right.byteLength === 0) return left;
  const out = new Uint8Array(left.byteLength + right.byteLength);
  out.set(left, 0);
  out.set(right, left.byteLength);
  return out;
}

function utf8Width(lead: number): number {
  if (lead < 0x80) return 1;
  if ((lead & 0xe0) === 0xc0) return 2;
  if ((lead & 0xf0) === 0xe0) return 3;
  if ((lead & 0xf8) === 0xf0) return 4;
  return 1;
}

/** 只解完整字符，末尾不完整的 UTF-8 留给下一块。 */
function splitCompleteUtf8(bytes: Uint8Array): { text: string; rest: Uint8Array } {
  let i = 0;
  while (i < bytes.length) {
    const need = utf8Width(bytes[i]);
    if (i + need > bytes.length) break;
    i += need;
  }
  return {
    text: i > 0 ? decodeUtf8Fallback(bytes.subarray(0, i)) : "",
    rest: bytes.subarray(i),
  };
}

/**
 * 复制成分片解码用的本地字节。
 * 真机 ArrayBuffer 经常过不了 instanceof，`new Uint8Array(buf)` 也会抛。
 */
function copyChunkBytes(data: unknown): Uint8Array | null {
  if (data == null || typeof data === "string") return null;
  if (ArrayBuffer.isView(data)) {
    const view = data as ArrayBufferView;
    try {
      const out = new Uint8Array(view.byteLength);
      out.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      return out;
    } catch {
      return null;
    }
  }
  const length = (data as { byteLength?: unknown }).byteLength;
  if (typeof length !== "number" || length < 0) return null;
  if (length === 0) return new Uint8Array(0);
  const buffer = data as ArrayBuffer;
  try {
    const view = new Uint8Array(buffer);
    const out = new Uint8Array(view.byteLength);
    out.set(view);
    return out;
  } catch {
    try {
      const view = new DataView(buffer);
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) out[i] = view.getUint8(i);
      return out;
    } catch {
      return null;
    }
  }
}

/** 兼容基础库只能通过 arrayBufferToBase64 读取的跨上下文分片。 */
export function base64ToBytes(input: string): Uint8Array | null {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const clean = input.replace(/[^A-Za-z0-9+/]/g, "");
  if (!clean || clean.length % 4 === 1) return null;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = alphabet.indexOf(clean[i] ?? "");
    const c1 = alphabet.indexOf(clean[i + 1] ?? "");
    const has2 = i + 2 < clean.length;
    const has3 = i + 3 < clean.length;
    const c2 = has2 ? alphabet.indexOf(clean[i + 2] ?? "") : -1;
    const c3 = has3 ? alphabet.indexOf(clean[i + 3] ?? "") : -1;
    if (c0 < 0 || c1 < 0 || (has2 && c2 < 0) || (has3 && c3 < 0)) return null;
    bytes.push((c0 << 2) | (c1 >> 4));
    if (has2) bytes.push(((c1 & 15) << 4) | (c2 >> 2));
    if (has3) bytes.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(bytes);
}

function readChunkBytes(data: unknown): Uint8Array | null {
  const copied = copyChunkBytes(data);
  if (copied && copied.byteLength > 0) return copied;
  const reader = uni as typeof uni & {
    arrayBufferToBase64?: (buffer: ArrayBuffer) => string;
  };
  if (typeof reader.arrayBufferToBase64 !== "function") return null;
  try {
    const b64 = reader.arrayBufferToBase64(data as ArrayBuffer);
    return typeof b64 === "string" && b64 ? base64ToBytes(b64) : null;
  } catch {
    return null;
  }
}

/** 安卓有时把分片当成 Latin-1 字符串。已经是正常文本则原样返回 null。 */
function latin1Bytes(text: string): Uint8Array | null {
  let high = false;
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code > 0xff) return null;
    if (code > 0x7f) high = true;
    out[i] = code;
  }
  return high ? out : null;
}

/**
 * 逐块解 UTF-8。半个中文留在解码器里，避免这一行 NDJSON 解析失败后气泡空白。
 * `useTextDecoder` 仅供测试关掉运行时自带的 TextDecoder。
 */
export class Utf8ChunkDecoder {
  private pending = new Uint8Array(0);
  private decoder: TextDecoder | null = null;

  constructor(useTextDecoder = true) {
    if (!useTextDecoder || typeof TextDecoder === "undefined") return;
    try {
      this.decoder = new TextDecoder("utf-8");
    } catch {
      this.decoder = null;
    }
  }

  pushBytes(bytes: Uint8Array): string {
    if (bytes.byteLength === 0) return "";
    if (this.decoder) {
      return this.decoder.decode(bytes, { stream: true });
    }
    const merged = concatBytes(this.pending, bytes);
    const split = splitCompleteUtf8(merged);
    this.pending = split.rest;
    return split.text;
  }

  push(data: unknown): string {
    if (typeof data === "string") {
      const binary = latin1Bytes(data);
      if (binary) return this.pushBytes(binary);
      return data;
    }
    const bytes = readChunkBytes(data);
    if (!bytes || bytes.byteLength === 0) return "";
    return this.pushBytes(bytes);
  }

  finish(): string {
    if (this.decoder) {
      const tail = this.decoder.decode();
      this.decoder = null;
      return tail;
    }
    const rest = this.pending;
    this.pending = new Uint8Array(0);
    return rest.byteLength ? decodeUtf8Fallback(rest) : "";
  }
}

/** iOS 真机没有 TextDecoder，分片字节解不出来界面就是空白。 */
function decodeUtf8Fallback(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
      continue;
    }
    if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
      continue;
    }
    if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      out += String.fromCharCode(
        ((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f),
      );
      i += 3;
      continue;
    }
    if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      let code =
        ((b0 & 0x07) << 18) |
        ((bytes[i + 1] & 0x3f) << 12) |
        ((bytes[i + 2] & 0x3f) << 6) |
        (bytes[i + 3] & 0x3f);
      code -= 0x10000;
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
      i += 4;
      continue;
    }
    i += 1;
  }
  return out;
}

/** 非流式响应一次解完整个请求体。 */
export function decodeChunk(data: unknown): string {
  const decoder = new Utf8ChunkDecoder();
  return decoder.push(data) + decoder.finish();
}
