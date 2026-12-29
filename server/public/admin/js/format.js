/** 后台展示用转义与数字格式。缺字段时返回占位，不抛错。 */

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function pct(n) {
  if (!n && n !== 0) return "—";
  return `${Math.round(Number(n) * 1000) / 10}%`;
}

/** 空值显示破折号。 */
export function dash(v) {
  if (v == null || v === "") return "—";
  return String(v);
}

const SHANGHAI_TZ = "Asia/Shanghai";

/** 把后台时间解析成 Date。无时区的 ISO 按 UTC 存库约定处理。 */
function parseAdminTime(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const raw = String(v).trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(raw)) return null;
  let iso = raw.includes("T") ? raw : raw.replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso)) {
    iso += "Z";
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 取出 Asia/Shanghai 的年月日时分。 */
function shanghaiParts(date) {
  const bag = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone: SHANGHAI_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  return bag;
}

/** 后台展示统一为北京时间，截到分钟。库内仍是 ISO/UTC，这里只改显示。 */
export function fmtTime(v) {
  if (v == null || v === "") return "—";
  const raw = String(v).trim();
  if (!raw) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(raw)) return raw;
  const date = parseAdminTime(v);
  if (!date) return raw.replace("T", " ").slice(0, 16);
  const p = shanghaiParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 把 UTC ISO 填进 datetime-local，按北京时间显示。 */
export function toShanghaiInput(v) {
  const date = parseAdminTime(v);
  if (!date) return "";
  const p = shanghaiParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** datetime-local 的值按北京时间解释，再转回 UTC ISO 写入。 */
export function shanghaiInputToIso(val) {
  const raw = String(val || "").trim();
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(raw);
  if (!match) return null;
  const date = new Date(`${match[1]}T${match[2]}:00+08:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/** 金额数字：最多 6 位小数，去掉末尾 0；非法返回空串。 */
export function yuanNumber(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return "";
  return String(Number(v.toFixed(6)));
}

/** 纳元转元；非法返回空串。 */
export function yuanFromNanos(nanos) {
  return yuanNumber(Number(nanos || 0) / 1_000_000_000);
}

/** 编辑框只去掉浮点误差，保留其余精度，避免保存时改变原额度。 */
export function yuanInputValue(value) {
  if (value == null) return "";
  if (value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  const rounded = Number(n.toFixed(6));
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(n)) * 8;
  if (Math.abs(n - rounded) <= tolerance) return String(rounded);
  return value;
}

/** 费用展示：优先元字段，其次纳元。 */
export function yuanText(yuan, nanos) {
  if (yuan != null && yuan !== "") {
    const n = Number(yuan);
    if (Number.isFinite(n)) return `¥${yuanNumber(n)}`;
  }
  if (nanos != null && nanos !== "") {
    const t = yuanFromNanos(nanos);
    if (t !== "") return `¥${t}`;
  }
  return "—";
}

/** 列表接口可能给 items 或 packs。 */
export function asItems(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.packs)) return data.packs;
  if (Array.isArray(data?.templates)) return data.templates;
  if (Array.isArray(data?.files)) return data.files;
  if (Array.isArray(data?.rows)) return data.rows;
  if (Array.isArray(data?.days)) return data.days;
  if (Array.isArray(data?.users)) return data.users;
  return [];
}

/** 告警字段可能是数组、带 items 的对象或纯数字。 */
export function alertItems(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.items)) return raw.items;
  if (Array.isArray(raw.packs)) return raw.packs;
  if (Array.isArray(raw.users)) return raw.users;
  return [];
}

export function alertCount(raw) {
  if (raw == null) return 0;
  if (typeof raw === "number") return raw;
  if (typeof raw.count === "number") return raw.count;
  if (typeof raw.total === "number") return raw.total;
  return alertItems(raw).length;
}
