/** 体验包默认配置、活动模板、发放、查询与按到期最早优先扣减。 */
import { getDb, nowIso } from "../db";
import { maskOpenid } from "../mask";
import { nanosToYuan, yuanToNanos } from "./pricing";
import type { GrantTrialPackInput, TrialPackConfig, TrialPackTemplate } from "./types";

export type { GrantTrialPackInput };

export const DEFAULT_TRIAL_PACK_CONFIG = {
  autoGrantNewUser: true,
  validDays: 7,
  photoQuota: 15,
  talkQuota: 15,
  costCapNanos: 500_000_000,
  note: "",
} as const;

export type PublicTrialPackConfig = {
  autoGrantNewUser: boolean;
  validDays: number;
  photoQuota: number;
  talkQuota: number;
  costCapYuan: number;
  costCapNanos: number;
  note: string;
  updatedAt?: string;
};

export type DbTrialPackRow = {
  id: number;
  user_id: number;
  source: string;
  note: string;
  valid_days: number;
  photo_quota: number;
  talk_quota: number;
  cost_cap_nanos: number;
  photos_used: number;
  talks_used: number;
  cost_used_nanos: number;
  granted_at: string;
  expires_at: string;
  created_at: string;
  template_id?: number | null;
  template_name?: string | null;
  revoked_at?: string | null;
  revoked_reason?: string | null;
};

export type TrialPackStatus = "active" | "expired" | "exhausted" | "revoked";

export type TrialPackView = {
  id: number;
  userId: number;
  source: string;
  note: string;
  validDays: number;
  photoQuota: number;
  talkQuota: number;
  costCapNanos: number;
  costCapYuan: number;
  photosUsed: number;
  photosRemaining: number;
  photoRemaining: number;
  remainingPhotos: number;
  talksUsed: number;
  talksRemaining: number;
  talkRemaining: number;
  remainingTalks: number;
  costUsedNanos: number;
  costUsedYuan: number;
  costRemainingNanos: number;
  costRemainingYuan: number;
  photos: { limit: number; used: number; remaining: number };
  talks: { limit: number; used: number; remaining: number };
  cost: {
    capNanos: number;
    capYuan: number;
    usedNanos: number;
    usedYuan: number;
    remainingNanos: number;
    remainingYuan: number;
  };
  grantedAt: string;
  expiresAt: string;
  createdAt: string;
  status: TrialPackStatus;
  active: boolean;
  templateId: number | null;
  templateName: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  sourceLabel: string;
};

export type TrialPackListItem = TrialPackView & {
  userNick: string;
  openidMasked: string;
};

export type TrialPackSelection =
  | { ok: true; pack: DbTrialPackRow; view: TrialPackView }
  | { ok: false; kind: "trial" | "photo" | "talk" | "cost" };

export type GrantedPackStatusFilter = "all" | TrialPackStatus;

export type GrantedTrialPackList = {
  total: number;
  items: TrialPackListItem[];
  packs: TrialPackListItem[];
  counts: { all: number; active: number; exhausted: number; expired: number; revoked: number };
  limit: number;
  offset: number;
};

type ConfigDbRow = {
  auto_grant_new_user: number;
  valid_days: number;
  photo_quota: number;
  talk_quota: number;
  cost_cap_nanos: number;
  note: string;
  updated_at: string;
};

type TemplateDbRow = {
  id: number;
  name: string;
  note: string;
  valid_days: number;
  photo_quota: number;
  talk_quota: number;
  cost_cap_nanos: number;
  enabled: number;
  created_at: string;
  updated_at: string;
};

type GrantedPackDbRow = DbTrialPackRow & {
  nickname: string;
  openid: string;
};

/** 模板已停用，后台发放应返回 400。 */
export class TrialPackTemplateDisabledError extends Error {
  constructor() {
    super("该模板已停用，不能发放");
    this.name = "TrialPackTemplateDisabledError";
  }
}

/** 解析非负整数；非法返回 null。 */
export function parseNonNegInt(raw: unknown): number | null {
  if (typeof raw === "string" && raw.trim() === "") return null;
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

/** 解析布尔；非法返回 null。 */
function parseBoolean(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (raw === 1 || raw === 0) return Boolean(raw);
  if (typeof raw === "string") {
    const value = raw.trim().toLowerCase();
    if (value === "true" || value === "1") return true;
    if (value === "false" || value === "0") return false;
  }
  return null;
}

/** 体验包来源的后台中文标签。 */
export function trialPackSourceLabel(source: string, templateName?: string | null): string {
  if (source === "default_new_user") return "新用户默认";
  if (source === "template" || source === "campaign") {
    const name = String(templateName || "").trim();
    return name || "活动模板";
  }
  if (source === "manual") return "手动自定义";
  return source || "手动自定义";
}

/** 行上是否已撤销。 */
function isRevokedRow(row: DbTrialPackRow): boolean {
  return Boolean(row.revoked_at && String(row.revoked_at).trim());
}

/** 缺行时写入默认体验包配置。 */
export function seedTrialPackConfigIfNeeded(): void {
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO trial_pack_config
       (id, auto_grant_new_user, valid_days, photo_quota, talk_quota, cost_cap_nanos, note, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      DEFAULT_TRIAL_PACK_CONFIG.autoGrantNewUser ? 1 : 0,
      DEFAULT_TRIAL_PACK_CONFIG.validDays,
      DEFAULT_TRIAL_PACK_CONFIG.photoQuota,
      DEFAULT_TRIAL_PACK_CONFIG.talkQuota,
      DEFAULT_TRIAL_PACK_CONFIG.costCapNanos,
      DEFAULT_TRIAL_PACK_CONFIG.note,
      ts
    );
}

/** 读取当前默认体验包配置。 */
export function getTrialPackConfig(): TrialPackConfig {
  seedTrialPackConfigIfNeeded();
  const row = getDb()
    .prepare(
      `SELECT auto_grant_new_user, valid_days, photo_quota, talk_quota, cost_cap_nanos, note, updated_at
       FROM trial_pack_config WHERE id = 1`
    )
    .get() as ConfigDbRow | undefined;
  if (!row) return { ...DEFAULT_TRIAL_PACK_CONFIG, updatedAt: nowIso() };
  return {
    autoGrantNewUser: Number(row.auto_grant_new_user) ? true : false,
    validDays: Number(row.valid_days),
    photoQuota: Number(row.photo_quota),
    talkQuota: Number(row.talk_quota),
    costCapNanos: Number(row.cost_cap_nanos),
    note: String(row.note || ""),
    updatedAt: String(row.updated_at),
  };
}

/** 后台展示用配置，费用同时给元与纳元。 */
export function publicTrialPackConfig(config = getTrialPackConfig()): PublicTrialPackConfig {
  return {
    autoGrantNewUser: config.autoGrantNewUser,
    validDays: config.validDays,
    photoQuota: config.photoQuota,
    talkQuota: config.talkQuota,
    costCapYuan: nanosToYuan(config.costCapNanos),
    costCapNanos: config.costCapNanos,
    note: config.note,
    updatedAt: config.updatedAt,
  };
}

/** 后台读取默认体验包配置。 */
export function readAdminTrialPackConfig(): PublicTrialPackConfig {
  return publicTrialPackConfig();
}

/** 兼容旧名称：内部配置行与公开配置结构相同。 */
export type TrialPackConfigRow = TrialPackConfig;

/** 仅用于测试/校验：将纳元格式化为后台展示的元。 */
export function formatNanosYuan(nanos: number): number {
  return nanosToYuan(nanos);
}

/** 后台更新默认体验包配置；缺省字段沿用当前值。 */
export function updateAdminTrialPackConfig(
  body: unknown
): { ok: true; config: PublicTrialPackConfig } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "body required" };
  }
  const input = body as Record<string, unknown>;
  const current = getTrialPackConfig();
  let autoGrantNewUser = current.autoGrantNewUser;
  let validDays = current.validDays;
  let photoQuota = current.photoQuota;
  let talkQuota = current.talkQuota;
  let costCapNanos = current.costCapNanos;
  let note = current.note;

  if (input.autoGrantNewUser !== undefined) {
    const parsed = parseBoolean(input.autoGrantNewUser);
    if (parsed === null) return { ok: false, message: "autoGrantNewUser must be boolean" };
    autoGrantNewUser = parsed;
  }
  if (input.validDays !== undefined) {
    const parsed = parseNonNegInt(input.validDays);
    if (parsed === null) return { ok: false, message: "validDays must be a non-negative integer" };
    validDays = parsed;
  }
  if (input.photoQuota !== undefined) {
    const parsed = parseNonNegInt(input.photoQuota);
    if (parsed === null) return { ok: false, message: "photoQuota must be a non-negative integer" };
    photoQuota = parsed;
  }
  if (input.talkQuota !== undefined) {
    const parsed = parseNonNegInt(input.talkQuota);
    if (parsed === null) return { ok: false, message: "talkQuota must be a non-negative integer" };
    talkQuota = parsed;
  }
  if (input.costCapNanos !== undefined) {
    const parsed = parseNonNegInt(input.costCapNanos);
    if (parsed === null) return { ok: false, message: "costCapNanos must be a non-negative integer" };
    costCapNanos = parsed;
  } else if (input.costCapYuan !== undefined) {
    const parsed = yuanToNanos(input.costCapYuan);
    if (parsed === null) return { ok: false, message: "costCapYuan must be a non-negative number" };
    costCapNanos = parsed;
  }
  if (input.note !== undefined) {
    if (input.note !== null && typeof input.note !== "string") {
      return { ok: false, message: "note must be string" };
    }
    note = String(input.note ?? "").trim().slice(0, 200);
  }

  getDb()
    .prepare(
      `INSERT INTO trial_pack_config
       (id, auto_grant_new_user, valid_days, photo_quota, talk_quota, cost_cap_nanos, note, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         auto_grant_new_user = excluded.auto_grant_new_user,
         valid_days = excluded.valid_days,
         photo_quota = excluded.photo_quota,
         talk_quota = excluded.talk_quota,
         cost_cap_nanos = excluded.cost_cap_nanos,
         note = excluded.note,
         updated_at = excluded.updated_at`
    )
    .run(autoGrantNewUser ? 1 : 0, validDays, photoQuota, talkQuota, costCapNanos, note, nowIso());
  return { ok: true, config: readAdminTrialPackConfig() };
}

/** 测试辅助：恢复默认模板。 */
export function resetTrialPackConfigForTests(): void {
  getDb().exec("DELETE FROM trial_pack_config;");
  seedTrialPackConfigIfNeeded();
}

/** 统计仍指向该模板 id 的已发放包数。 */
function grantedCountForTemplate(templateId: number): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS n FROM trial_packs WHERE template_id = ?")
    .get(templateId) as { n: number } | undefined;
  return Number(row?.n) || 0;
}

/** 将活动模板行转为后台展示结构。 */
function mapTemplate(row: TemplateDbRow): TrialPackTemplate {
  const costCapNanos = Number(row.cost_cap_nanos) || 0;
  const id = Number(row.id);
  return {
    id,
    name: String(row.name || ""),
    note: String(row.note || ""),
    validDays: Number(row.valid_days) || 0,
    photoQuota: Number(row.photo_quota) || 0,
    talkQuota: Number(row.talk_quota) || 0,
    costCapNanos,
    costCapYuan: nanosToYuan(costCapNanos),
    enabled: Number(row.enabled) !== 0,
    grantedCount: grantedCountForTemplate(id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/** 列出活动体验包模板。 */
export function listTrialPackTemplates(): TrialPackTemplate[] {
  const rows = getDb()
    .prepare("SELECT * FROM trial_pack_templates ORDER BY id DESC")
    .all() as TemplateDbRow[];
  return rows.map(mapTemplate);
}

/** 读取单个活动模板。 */
export function getTrialPackTemplate(id: number): TrialPackTemplate | undefined {
  const row = getDb().prepare("SELECT * FROM trial_pack_templates WHERE id = ?").get(id) as
    | TemplateDbRow
    | undefined;
  return row ? mapTemplate(row) : undefined;
}

/** 从请求体解析模板额度；缺省字段沿用 fallback。 */
function parseTemplateQuotaFields(
  input: Record<string, unknown>,
  fallback: {
    validDays: number;
    photoQuota: number;
    talkQuota: number;
    costCapNanos: number;
  },
  requirePresent: boolean
):
  | { ok: true; validDays: number; photoQuota: number; talkQuota: number; costCapNanos: number }
  | { ok: false; message: string } {
  const validDays =
    input.validDays === undefined || input.validDays === ""
      ? requirePresent
        ? null
        : fallback.validDays
      : parseNonNegInt(input.validDays);
  const photoQuota =
    input.photoQuota === undefined || input.photoQuota === ""
      ? requirePresent
        ? null
        : fallback.photoQuota
      : parseNonNegInt(input.photoQuota);
  const talkQuota =
    input.talkQuota === undefined || input.talkQuota === ""
      ? requirePresent
        ? null
        : fallback.talkQuota
      : parseNonNegInt(input.talkQuota);
  let costCapNanos = fallback.costCapNanos;
  if (input.costCapNanos !== undefined) {
    const parsed = parseNonNegInt(input.costCapNanos);
    if (parsed === null) return { ok: false, message: "costCapNanos must be a non-negative integer" };
    costCapNanos = parsed;
  } else if (input.costCapYuan !== undefined) {
    const parsed = yuanToNanos(input.costCapYuan);
    if (parsed === null) return { ok: false, message: "costCapYuan must be a non-negative number" };
    costCapNanos = parsed;
  }
  if (validDays === null) return { ok: false, message: "validDays must be a non-negative integer" };
  if (photoQuota === null) return { ok: false, message: "photoQuota must be a non-negative integer" };
  if (talkQuota === null) return { ok: false, message: "talkQuota must be a non-negative integer" };
  return { ok: true, validDays, photoQuota, talkQuota, costCapNanos };
}

/** 创建活动模板；字段缺省时沿用当前默认配置。新模板默认启用。 */
export function createTrialPackTemplate(
  body: unknown
): { ok: true; template: TrialPackTemplate } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "body required" };
  }
  const input = body as Record<string, unknown>;
  const config = getTrialPackConfig();
  const name = String(input.name ?? input.note ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, message: "name required" };
  const note = String(input.note ?? name).trim().slice(0, 200);
  const quotas = parseTemplateQuotaFields(input, config, false);
  if (!quotas.ok) return quotas;
  let enabled = true;
  if (input.enabled !== undefined) {
    const parsed = parseBoolean(input.enabled);
    if (parsed === null) return { ok: false, message: "enabled must be boolean" };
    enabled = parsed;
  }
  const ts = nowIso();
  const inserted = getDb()
    .prepare(
      `INSERT INTO trial_pack_templates
       (name, note, valid_days, photo_quota, talk_quota, cost_cap_nanos, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(name, note, quotas.validDays, quotas.photoQuota, quotas.talkQuota, quotas.costCapNanos, enabled ? 1 : 0, ts, ts);
  const template = getTrialPackTemplate(inserted.lastInsertRowid);
  if (!template) throw new Error("trial pack template insert failed");
  return { ok: true, template };
}

/** 更新活动模板；缺省字段沿用当前值。 */
export function updateTrialPackTemplate(
  id: number,
  body: unknown
): { ok: true; template: TrialPackTemplate } | { ok: false; message: string; missing?: boolean } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "body required" };
  }
  const current = getTrialPackTemplate(id);
  if (!current) return { ok: false, message: "trial pack template not found", missing: true };
  const input = body as Record<string, unknown>;
  const name =
    input.name === undefined ? current.name : String(input.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, message: "name required" };
  const note =
    input.note === undefined ? current.note : String(input.note ?? "").trim().slice(0, 200);
  const quotas = parseTemplateQuotaFields(
    input,
    {
      validDays: current.validDays,
      photoQuota: current.photoQuota,
      talkQuota: current.talkQuota,
      costCapNanos: current.costCapNanos,
    },
    false
  );
  if (!quotas.ok) return quotas;
  let enabled = current.enabled;
  if (input.enabled !== undefined) {
    const parsed = parseBoolean(input.enabled);
    if (parsed === null) return { ok: false, message: "enabled must be boolean" };
    enabled = parsed;
  }
  getDb()
    .prepare(
      `UPDATE trial_pack_templates
       SET name = ?, note = ?, valid_days = ?, photo_quota = ?, talk_quota = ?,
           cost_cap_nanos = ?, enabled = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      name,
      note,
      quotas.validDays,
      quotas.photoQuota,
      quotas.talkQuota,
      quotas.costCapNanos,
      enabled ? 1 : 0,
      nowIso(),
      id
    );
  const template = getTrialPackTemplate(id);
  if (!template) throw new Error("trial pack template update failed");
  return { ok: true, template };
}

/** 仅切换模板启用状态。 */
export function setTrialPackTemplateEnabled(
  id: number,
  enabled: boolean
): { ok: true; template: TrialPackTemplate } | { ok: false; message: string; missing?: boolean } {
  return updateTrialPackTemplate(id, { enabled });
}

/** 删除模板：先把已发放包的 template_id 置空并保留 template_name。模板不存在返回 false。 */
export function deleteTrialPackTemplate(id: number): boolean {
  const exist = getDb().prepare("SELECT id FROM trial_pack_templates WHERE id = ?").get(id);
  if (!exist) return false;
  getDb().transaction(() => {
    getDb().prepare("UPDATE trial_packs SET template_id = NULL WHERE template_id = ?").run(id);
    getDb().prepare("DELETE FROM trial_pack_templates WHERE id = ?").run(id);
  });
  return true;
}

/** 将库中体验包行转为带剩余额度的展示结构；撤销优先于过期/用尽。 */
export function mapTrialPackRow(row: DbTrialPackRow, now = new Date()): TrialPackView {
  const photoQuota = Number(row.photo_quota) || 0;
  const talkQuota = Number(row.talk_quota) || 0;
  const costCapNanos = Number(row.cost_cap_nanos) || 0;
  const photosUsed = Number(row.photos_used) || 0;
  const talksUsed = Number(row.talks_used) || 0;
  const costUsedNanos = Number(row.cost_used_nanos) || 0;
  const photosRemaining = Math.max(0, photoQuota - photosUsed);
  const talksRemaining = Math.max(0, talkQuota - talksUsed);
  const costRemainingNanos = Math.max(0, costCapNanos - costUsedNanos);
  const expiresMs = new Date(String(row.expires_at)).getTime();
  const expired = !Number.isFinite(expiresMs) || expiresMs <= now.getTime();
  const exhausted =
    photosUsed >= photoQuota || talksUsed >= talkQuota || costUsedNanos >= costCapNanos;
  const revoked = isRevokedRow(row);
  const status: TrialPackStatus = revoked
    ? "revoked"
    : expired
      ? "expired"
      : exhausted
        ? "exhausted"
        : "active";
  const costCapYuan = nanosToYuan(costCapNanos);
  const costUsedYuan = nanosToYuan(costUsedNanos);
  const costRemainingYuan = nanosToYuan(costRemainingNanos);
  const source = String(row.source || "manual");
  const templateId = row.template_id == null ? null : Number(row.template_id);
  const templateName = row.template_name == null || String(row.template_name).trim() === ""
    ? null
    : String(row.template_name);
  const revokedAt = revoked ? String(row.revoked_at) : null;
  const revokedReason =
    row.revoked_reason == null || String(row.revoked_reason) === ""
      ? revoked
        ? ""
        : null
      : String(row.revoked_reason);
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    source,
    note: String(row.note || ""),
    validDays: Number(row.valid_days) || 0,
    photoQuota,
    talkQuota,
    costCapNanos,
    costCapYuan,
    photosUsed,
    photosRemaining,
    photoRemaining: photosRemaining,
    remainingPhotos: photosRemaining,
    talksUsed,
    talksRemaining,
    talkRemaining: talksRemaining,
    remainingTalks: talksRemaining,
    costUsedNanos,
    costUsedYuan,
    costRemainingNanos,
    costRemainingYuan,
    photos: { limit: photoQuota, used: photosUsed, remaining: photosRemaining },
    talks: { limit: talkQuota, used: talksUsed, remaining: talksRemaining },
    cost: {
      capNanos: costCapNanos,
      capYuan: costCapYuan,
      usedNanos: costUsedNanos,
      usedYuan: costUsedYuan,
      remainingNanos: costRemainingNanos,
      remainingYuan: costRemainingYuan,
    },
    grantedAt: String(row.granted_at),
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
    status,
    active: status === "active",
    templateId: Number.isInteger(templateId) && (templateId as number) > 0 ? templateId : null,
    templateName,
    revokedAt,
    revokedReason,
    sourceLabel: trialPackSourceLabel(source, templateName),
  };
}

/** 按 id 读取体验包。 */
export function getTrialPackRowById(id: number): DbTrialPackRow | undefined {
  return getDb().prepare("SELECT * FROM trial_packs WHERE id = ?").get(id) as
    | DbTrialPackRow
    | undefined;
}

/** 新用户/首次进入自动发放默认体验包；同一用户只自动发放一次。备注取配置 note。 */
export function ensureAutoGrantTrialPack(userId: number, now = new Date()): number | null {
  const config = getTrialPackConfig();
  if (!config.autoGrantNewUser) return null;
  const timestamp = now.toISOString();
  const expiresAt = new Date(now.getTime() + config.validDays * 86_400_000).toISOString();
  const note = String(config.note || "").trim().slice(0, 200);
  const result = getDb()
    .prepare(
      `INSERT OR IGNORE INTO trial_packs
       (user_id, source, note, valid_days, photo_quota, talk_quota, cost_cap_nanos,
        photos_used, talks_used, cost_used_nanos, granted_at, expires_at, created_at)
       VALUES (?, 'default_new_user', ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)`
    )
    .run(
      userId,
      note,
      config.validDays,
      config.photoQuota,
      config.talkQuota,
      config.costCapNanos,
      timestamp,
      expiresAt,
      timestamp
    );
  return result.changes > 0 ? result.lastInsertRowid : null;
}

/** 管理后台手动发放/追加体验包；未覆盖的字段沿用当前默认模板。 */
export function grantTrialPack(
  userId: number,
  input: GrantTrialPackInput = {},
  now = new Date()
): TrialPackView {
  const config = getTrialPackConfig();
  const template =
    input.templateId != null ? getTrialPackTemplate(Number(input.templateId)) : undefined;
  if (input.templateId != null && !template) {
    throw new Error("trial pack template not found");
  }
  if (template && !template.enabled) {
    throw new TrialPackTemplateDisabledError();
  }
  const useDefault = input.useDefault === true;
  const validDays = useDefault
    ? config.validDays
    : input.validDays ?? template?.validDays ?? config.validDays;
  const photoQuota = useDefault
    ? config.photoQuota
    : input.photoQuota ?? template?.photoQuota ?? config.photoQuota;
  const talkQuota = useDefault
    ? config.talkQuota
    : input.talkQuota ?? template?.talkQuota ?? config.talkQuota;
  const costCapNanos = useDefault
    ? config.costCapNanos
    : input.costCapNanos ?? template?.costCapNanos ?? config.costCapNanos;
  const note = String(input.note ?? template?.note ?? "").trim().slice(0, 200);
  const source = template ? "template" : "manual";
  const templateId = template ? template.id : null;
  const templateName = template ? template.name : null;
  const timestamp = now.toISOString();
  const expiresAt = new Date(now.getTime() + validDays * 86_400_000).toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO trial_packs
       (user_id, source, note, valid_days, photo_quota, talk_quota, cost_cap_nanos,
        photos_used, talks_used, cost_used_nanos, granted_at, expires_at, created_at,
        template_id, template_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      source,
      note,
      validDays,
      photoQuota,
      talkQuota,
      costCapNanos,
      timestamp,
      expiresAt,
      timestamp,
      templateId,
      templateName
    );
  const row = getTrialPackRowById(result.lastInsertRowid);
  if (!row) throw new Error("trial pack insert failed");
  return mapTrialPackRow(row, now);
}

/** 查询用户生效中及历史体验包，生效中的按到期最早优先排列。 */
export function listUserTrialPacks(userId: number, now = new Date()): TrialPackView[] {
  const rows = getDb()
    .prepare("SELECT * FROM trial_packs WHERE user_id = ? ORDER BY id ASC")
    .all(userId) as DbTrialPackRow[];
  const items = rows.map((row) => mapTrialPackRow(row, now));
  items.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.active) {
      const byExpiry = a.expiresAt.localeCompare(b.expiresAt);
      return byExpiry !== 0 ? byExpiry : a.id - b.id;
    }
    const byExpiry = b.expiresAt.localeCompare(a.expiresAt);
    return byExpiry !== 0 ? byExpiry : b.id - a.id;
  });
  return items;
}

/** 管理端用户列表使用的简要体验包汇总；生效数不含已撤销。 */
export function summarizeUserTrialPacks(userId: number, now = new Date()) {
  const items = listUserTrialPacks(userId, now);
  const active = items.filter((item) => item.active);
  return {
    activeCount: active.length,
    totalCount: items.length,
    photosRemaining: active.reduce((sum, item) => sum + item.photosRemaining, 0),
    talksRemaining: active.reduce((sum, item) => sum + item.talksRemaining, 0),
    costRemainingNanos: active.reduce((sum, item) => sum + item.costRemainingNanos, 0),
    nextExpiresAt: active[0]?.expiresAt ?? null,
  };
}

/** 客户端额度展示使用：取到期最早且仍在生效的体验包。 */
export function getActiveTrialPackForDisplay(
  userId: number,
  now = new Date()
): TrialPackView | undefined {
  const rows = getDb()
    .prepare(
      `SELECT * FROM trial_packs
       WHERE user_id = ? AND expires_at > ? AND revoked_at IS NULL
       ORDER BY expires_at ASC, id ASC`
    )
    .all(userId, now.toISOString()) as DbTrialPackRow[];
  for (const row of rows) {
    const view = mapTrialPackRow(row, now);
    if (view.active) return view;
  }
  return undefined;
}

/**
 * 选择本轮扣减的体验包：
 * - 新的一轮：必须未过期、未撤销且识图/对话/费用三个维度都满足本轮需求，多份有效包按 expires_at ASC, id ASC；
 * - 失败重试：只校验未过期、未撤销与费用还能预扣，本轮不重复扣照片和对话。
 */
export function selectTrialPackForTurn(params: {
  userId: number;
  photoCount: number;
  reservedNanos: number;
  isRetry: boolean;
  preferredPackId?: number | null;
  now?: Date;
}): TrialPackSelection {
  const now = params.now ?? new Date();
  const photoCount = Math.max(0, Math.trunc(params.photoCount || 0));
  const reservedNanos = Math.max(0, Math.trunc(params.reservedNanos || 0));
  const rows = getDb()
    .prepare(
      `SELECT * FROM trial_packs
       WHERE user_id = ? AND expires_at > ? AND revoked_at IS NULL
       ORDER BY expires_at ASC, id ASC`
    )
    .all(params.userId, now.toISOString()) as DbTrialPackRow[];
  if (!rows.length) return { ok: false, kind: "trial" };

  const costOk = (row: DbTrialPackRow): boolean =>
    Number(row.cost_cap_nanos) > 0 &&
    Number(row.cost_used_nanos) < Number(row.cost_cap_nanos) &&
    Number(row.cost_used_nanos) + reservedNanos <= Number(row.cost_cap_nanos);

  if (params.isRetry) {
    const ordered =
      params.preferredPackId != null
        ? [...rows].sort((a, b) => {
            if (a.id === params.preferredPackId) return -1;
            if (b.id === params.preferredPackId) return 1;
            return 0;
          })
        : rows;
    const chosen = ordered.find(costOk);
    if (chosen) return { ok: true, pack: chosen, view: mapTrialPackRow(chosen, now) };
    return { ok: false, kind: "cost" };
  }

  const photoOk = (row: DbTrialPackRow): boolean =>
    photoCount <= 0
      ? true
      : Number(row.photo_quota) > 0 &&
        Number(row.photos_used) < Number(row.photo_quota) &&
        Number(row.photos_used) + photoCount <= Number(row.photo_quota);
  const talkOk = (row: DbTrialPackRow): boolean =>
    Number(row.talk_quota) > 0 &&
    Number(row.talks_used) < Number(row.talk_quota) &&
    Number(row.talks_used) + 1 <= Number(row.talk_quota);

  const chosen = rows.find((row) => photoOk(row) && talkOk(row) && costOk(row));
  if (chosen) return { ok: true, pack: chosen, view: mapTrialPackRow(chosen, now) };

  const anyTalk = rows.some(talkOk);
  const anyPhoto = rows.some((row) => photoOk(row) && talkOk(row));
  const anyCost = rows.some((row) => talkOk(row) && costOk(row));
  if (!anyTalk) return { ok: false, kind: "talk" };
  if (photoCount > 0 && !anyPhoto) return { ok: false, kind: "photo" };
  if (!anyCost) return { ok: false, kind: "cost" };
  return { ok: false, kind: "trial" };
}

/** 新轮次在选中的体验包上记 1 轮对话和本轮新图张数。 */
export function consumeTrialPackTurn(packId: number, photoCount: number): void {
  const photos = Math.max(0, Math.trunc(photoCount || 0));
  getDb()
    .prepare(
      "UPDATE trial_packs SET photos_used = photos_used + ?, talks_used = talks_used + 1 WHERE id = ?"
    )
    .run(photos, packId);
}

/** 结算时把实际费用记到体验包。 */
export function addTrialPackCost(packId: number, chargedNanos: number): void {
  getDb()
    .prepare("UPDATE trial_packs SET cost_used_nanos = cost_used_nanos + ? WHERE id = ?")
    .run(Math.max(0, Math.trunc(chargedNanos || 0)), packId);
}

/** SQLite LIKE 通配符转义。 */
function likeContains(raw: string): string {
  return `%${raw.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
}

/** 与总览告警相同：生效中且 expires_at 落在 now 之后、withinMs 之内。 */
export function isExpiringActivePack(
  pack: { active: boolean; expiresAt: string },
  now: Date,
  withinMs = 3 * 86_400_000
): boolean {
  if (!pack.active) return false;
  const expiresMs = new Date(String(pack.expiresAt)).getTime();
  if (!Number.isFinite(expiresMs)) return false;
  const nowMs = now.getTime();
  return expiresMs > nowMs && expiresMs <= nowMs + Math.max(0, withinMs);
}

/** 全局已发放体验包列表，可按状态、用户模糊词、模板和即将到期筛选。 */
export function listGrantedTrialPacks(query: {
  status?: GrantedPackStatusFilter;
  q?: string;
  templateId?: number;
  expiring?: boolean;
  limit: number;
  offset: number;
  now?: Date;
}): GrantedTrialPackList {
  const now = query.now ?? new Date();
  const status = query.status ?? "all";
  const q = String(query.q || "").trim();
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (query.templateId != null) {
    where.push("p.template_id = ?");
    params.push(query.templateId);
  }
  if (q) {
    const like = likeContains(q);
    where.push(
      "(COALESCE(NULLIF(u.nickname, ''), '铁子') LIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT) LIKE ? ESCAPE '\\' OR u.openid LIKE ? ESCAPE '\\')"
    );
    params.push(like, like, like);
  }
  const sql = `SELECT p.*, u.nickname, u.openid
    FROM trial_packs p
    JOIN users u ON u.id = p.user_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY p.id DESC`;
  const rows = getDb().prepare(sql).all(...params) as GrantedPackDbRow[];
  const mapped = rows.map((row) => {
    const view = mapTrialPackRow(row, now);
    return {
      ...view,
      userNick: String(row.nickname || "") || "铁子",
      openidMasked: maskOpenid(row.openid || ""),
    };
  });
  const counts = {
    all: mapped.length,
    active: mapped.filter((item) => item.status === "active").length,
    exhausted: mapped.filter((item) => item.status === "exhausted").length,
    expired: mapped.filter((item) => item.status === "expired").length,
    revoked: mapped.filter((item) => item.status === "revoked").length,
  };
  let filtered = status === "all" ? mapped : mapped.filter((item) => item.status === status);
  if (query.expiring) {
    filtered = filtered.filter((item) => isExpiringActivePack(item, now));
  }
  const items = filtered.slice(query.offset, query.offset + query.limit);
  return {
    total: filtered.length,
    items,
    packs: items,
    counts,
    limit: query.limit,
    offset: query.offset,
  };
}

/** 撤销体验包；已撤销则原样返回 alreadyRevoked。包不存在返回 null。 */
export function revokeTrialPack(
  id: number,
  reason = "",
  now = new Date()
): { alreadyRevoked: boolean; pack: TrialPackView } | null {
  const row = getTrialPackRowById(id);
  if (!row) return null;
  if (isRevokedRow(row)) {
    return { alreadyRevoked: true, pack: mapTrialPackRow(row, now) };
  }
  const revokedReason = String(reason || "").trim().slice(0, 200);
  getDb()
    .prepare("UPDATE trial_packs SET revoked_at = ?, revoked_reason = ? WHERE id = ?")
    .run(now.toISOString(), revokedReason, id);
  const next = getTrialPackRowById(id);
  if (!next) return null;
  return { alreadyRevoked: false, pack: mapTrialPackRow(next, now) };
}

/** 硬删除体验包：先把费用账本上的 trial_pack_id 置空再删包，账本行保留。 */
export function deleteTrialPack(id: number): boolean {
  const row = getTrialPackRowById(id);
  if (!row) return false;
  getDb().transaction(() => {
    getDb().prepare("UPDATE ai_turn_charges SET trial_pack_id = NULL WHERE trial_pack_id = ?").run(id);
    getDb().prepare("DELETE FROM trial_packs WHERE id = ?").run(id);
  });
  return true;
}

/** 当前仍生效的体验包数量。 */
export function countActiveTrialPacks(now = new Date()): number {
  const rows = getDb()
    .prepare("SELECT * FROM trial_packs WHERE revoked_at IS NULL")
    .all() as DbTrialPackRow[];
  return rows.filter((row) => mapTrialPackRow(row, now).active).length;
}

export type PackAlertItem = {
  packId: number;
  userId: number;
  nick: string;
  expiresAt: string;
};

/** 生效中且将在 withinMs 内到期的体验包。 */
export function listExpiringActivePacks(withinMs: number, now = new Date()): PackAlertItem[] {
  const deadline = new Date(now.getTime() + Math.max(0, withinMs)).toISOString();
  const rows = getDb()
    .prepare(
      `SELECT p.*, u.nickname
       FROM trial_packs p
       JOIN users u ON u.id = p.user_id
       WHERE p.revoked_at IS NULL AND p.expires_at > ? AND p.expires_at <= ?
       ORDER BY p.expires_at ASC, p.id ASC`
    )
    .all(now.toISOString(), deadline) as (DbTrialPackRow & { nickname: string })[];
  return rows
    .map((row) => ({ row, view: mapTrialPackRow(row, now) }))
    .filter(({ view }) => isExpiringActivePack(view, now, withinMs))
    .map(({ row }) => ({
      packId: Number(row.id),
      userId: Number(row.user_id),
      nick: String(row.nickname || "") || "铁子",
      expiresAt: String(row.expires_at),
    }));
}

/** 已用尽且未撤销的体验包。 */
export function listExhaustedUnrevokedPacks(now = new Date()): PackAlertItem[] {
  const rows = getDb()
    .prepare(
      `SELECT p.*, u.nickname
       FROM trial_packs p
       JOIN users u ON u.id = p.user_id
       WHERE p.revoked_at IS NULL
       ORDER BY p.id DESC`
    )
    .all() as (DbTrialPackRow & { nickname: string })[];
  return rows
    .filter((row) => mapTrialPackRow(row, now).status === "exhausted")
    .map((row) => ({
      packId: Number(row.id),
      userId: Number(row.user_id),
      nick: String(row.nickname || "") || "铁子",
      expiresAt: String(row.expires_at),
    }));
}

/** 未撤销体验包中费用占用达到阈值或剩余接近 0 的包。 */
export function listHighCostTrialPacks(ratio = 0.8, now = new Date()): {
  packId: number;
  userId: number;
  nick: string;
  costUsedYuan: number;
  costCapYuan: number;
  ratio: number;
}[] {
  const rows = getDb()
    .prepare(
      `SELECT p.*, u.nickname
       FROM trial_packs p
       JOIN users u ON u.id = p.user_id
       WHERE p.revoked_at IS NULL`
    )
    .all() as (DbTrialPackRow & { nickname: string })[];
  const out: {
    packId: number;
    userId: number;
    nick: string;
    costUsedYuan: number;
    costCapYuan: number;
    ratio: number;
  }[] = [];
  for (const row of rows) {
    const view = mapTrialPackRow(row, now);
    if (view.status === "expired") continue;
    const cap = view.costCapNanos;
    const used = view.costUsedNanos;
    const usedRatio = cap > 0 ? used / cap : used > 0 ? 1 : 0;
    if (usedRatio >= ratio || view.costRemainingNanos <= 0) {
      out.push({
        packId: view.id,
        userId: view.userId,
        nick: String(row.nickname || "") || "铁子",
        costUsedYuan: view.costUsedYuan,
        costCapYuan: view.costCapYuan,
        ratio: Number(usedRatio.toFixed(4)),
      });
    }
  }
  return out;
}
