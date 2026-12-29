/** 管理端账号档位、档位限额与体验包配置/发放。 */
import type { IRouter, Response } from "express";
import { yuanToNanos } from "../billing/pricing";
import { getDb } from "../db";
import { isPlanKind, type PlanKind } from "../plans";
import {
  parseAdminTierLimitsBody,
  readAdminTierLimits,
  writeAdminTierLimits,
  type AdminTierLimitsPayload,
} from "../plan-tier-config";
import { adminUserPlanFields, setUserPlan } from "../plan-service";
import { grantEntitlement } from "../billing/entitlements";
import {
  createTrialPackTemplate,
  deleteTrialPackTemplate,
  listGrantedTrialPacks,
  listTrialPackTemplates,
  listUserTrialPacks,
  readAdminTrialPackConfig,
  TrialPackTemplateDisabledError,
  updateAdminTrialPackConfig,
  updateTrialPackTemplate,
  type GrantedPackStatusFilter,
  type GrantTrialPackInput,
} from "../billing/trial-packs";
import type { PublicTrialPackConfig } from "../billing/trial-packs";
import { pageParams, positiveId } from "./admin-query";

function parseExpiresAt(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function positiveUserId(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

function userExists(id: number): boolean {
  return Boolean(getDb().prepare("SELECT id FROM users WHERE id = ?").get(id));
}

export function patchUserPlanHandler(
  req: { params: { id?: string }; body?: { plan?: unknown; expiresAt?: unknown } },
  res: Response
): void {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  const user = getDb().prepare("SELECT id FROM users WHERE id = ?").get(id);
  if (!user) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const planRaw = req.body?.plan;
  let plan: PlanKind;
  if (planRaw === "self") plan = "own";
  else if (isPlanKind(planRaw)) plan = planRaw;
  else {
    res.status(400).json({ error: "bad_request", message: "plan must be daily, train, or own" });
    return;
  }
  const expiresAt = parseExpiresAt(req.body?.expiresAt);
  if (plan === "train" && req.body?.expiresAt != null && req.body.expiresAt !== "" && !expiresAt) {
    res.status(400).json({ error: "bad_request", message: "invalid expiresAt" });
    return;
  }
  if (plan !== "train" && req.body?.expiresAt != null && req.body.expiresAt !== "") {
    res.status(400).json({ error: "bad_request", message: "expiresAt only for train plan" });
    return;
  }
  setUserPlan(id, plan, expiresAt);
  const fields = adminUserPlanFields(id);
  res.json({ ok: true, plan: fields.plan, expiresAt: fields.expiresAt });
}

function presentTierLimits(limits: AdminTierLimitsPayload) {
  return {
    daily: { ...limits.daily },
    train: {
      ...limits.train,
      cycleCostCapYuan: limits.train.cycleCostCapNanos / 1_000_000_000,
    },
  };
}

function getPlanLimitsHandler(_req: unknown, res: Response): void {
  res.json(presentTierLimits(readAdminTierLimits()));
}

function patchPlanLimitsHandler(req: { body?: unknown }, res: Response): void {
  const parsed = parseAdminTierLimitsBody(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: "bad_request", message: parsed.message });
    return;
  }
  const limits = writeAdminTierLimits(parsed.value);
  res.json({ ok: true, limits: presentTierLimits(limits) });
}

function getTrialPackConfigHandler(_req: unknown, res: Response): void {
  res.json(readAdminTrialPackConfig());
}

function putTrialPackConfigHandler(req: { body?: unknown }, res: Response): void {
  const raw = req.body;
  const body =
    raw && typeof raw === "object" && !Array.isArray(raw) && "config" in raw &&
    (raw as { config?: unknown }).config && typeof (raw as { config?: unknown }).config === "object"
      ? (raw as { config: unknown }).config
      : raw;
  const parsed = updateAdminTrialPackConfig(body);
  if (!parsed.ok) {
    res.status(400).json({ error: "bad_request", message: parsed.message });
    return;
  }
  const config: PublicTrialPackConfig = parsed.config;
  res.json({ ok: true, ...config, config });
}

function parseNonNegIntField(
  raw: unknown,
  name: string
): { ok: true; value: number | undefined } | { ok: false; message: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: undefined };
  if (typeof raw === "boolean") return { ok: false, message: `${name} must be a non-negative integer` };
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    return { ok: false, message: `${name} must be a non-negative integer` };
  }
  return { ok: true, value: n };
}

function parseGrantInput(
  body: unknown
): { ok: true; value: GrantTrialPackInput } | { ok: false; message: string } {
  if (body === undefined || body === null) {
    return { ok: true, value: { useDefault: false, note: "" } };
  }
  if (typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "body required" };
  }
  const b = body as Record<string, unknown>;
  if (b.useDefault !== undefined && typeof b.useDefault !== "boolean") {
    return { ok: false, message: "useDefault must be boolean" };
  }
  if (b.templateId !== undefined && b.templateId !== null && b.templateId !== "") {
    const templateId = parseNonNegIntField(b.templateId, "templateId");
    if (!templateId.ok) return templateId;
    if (!templateId.value) return { ok: false, message: "templateId must be a positive integer" };
  }
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") {
    return { ok: false, message: "note must be string" };
  }
  const useDefault = b.useDefault === true;
  const note = b.note == null ? "" : String(b.note).trim().slice(0, 200);
  const validDays = parseNonNegIntField(b.validDays, "validDays");
  if (!validDays.ok) return validDays;
  const photoQuota = parseNonNegIntField(b.photoQuota, "photoQuota");
  if (!photoQuota.ok) return photoQuota;
  const talkQuota = parseNonNegIntField(b.talkQuota, "talkQuota");
  if (!talkQuota.ok) return talkQuota;

  let costCapNanos: number | undefined;
  if (b.costCapNanos !== undefined && b.costCapNanos !== null && b.costCapNanos !== "") {
    if (typeof b.costCapNanos === "boolean") {
      return { ok: false, message: "costCapNanos must be a non-negative integer" };
    }
    const n = typeof b.costCapNanos === "number" ? b.costCapNanos : Number(b.costCapNanos);
    if (!Number.isInteger(n) || n < 0) {
      return { ok: false, message: "costCapNanos must be a non-negative integer" };
    }
    costCapNanos = n;
  } else if (b.costCapYuan !== undefined && b.costCapYuan !== null && b.costCapYuan !== "") {
    const nanos = yuanToNanos(b.costCapYuan);
    if (nanos === null) return { ok: false, message: "costCapYuan must be a non-negative number" };
    costCapNanos = nanos;
  }

  const templateId =
    b.templateId === undefined || b.templateId === null || b.templateId === ""
      ? undefined
      : Number(b.templateId);
  if (useDefault) {
    return { ok: true, value: { useDefault: true, note } };
  }
  return {
    ok: true,
    value: {
      useDefault: false,
      note,
      ...(templateId !== undefined ? { templateId } : {}),
      ...(validDays.value !== undefined ? { validDays: validDays.value } : {}),
      ...(photoQuota.value !== undefined ? { photoQuota: photoQuota.value } : {}),
      ...(talkQuota.value !== undefined ? { talkQuota: talkQuota.value } : {}),
      ...(costCapNanos !== undefined ? { costCapNanos } : {}),
    },
  };
}

function grantUserTrialPackHandler(
  req: { params: { id?: string }; body?: unknown },
  res: Response
): void {
  const id = positiveUserId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  if (!userExists(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const parsed = parseGrantInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: "bad_request", message: parsed.message });
    return;
  }
  try {
    const granted = grantEntitlement({ kind: "trial_pack", userId: id, pack: parsed.value });
    if (granted.kind !== "trial_pack") {
      res.status(500).json({ error: "internal", message: "grant failed" });
      return;
    }
    const pack = granted.pack;
    res.json({ ok: true, ...pack, pack });
  } catch (error) {
    if (error instanceof TrialPackTemplateDisabledError) {
      res.status(400).json({ error: "bad_request", message: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : "grant failed";
    if (/template not found/i.test(message)) {
      res.status(404).json({ error: "not_found", message: "trial pack template not found" });
      return;
    }
    throw error;
  }
}

function listTrialPackTemplatesHandler(_req: unknown, res: Response): void {
  const items = listTrialPackTemplates();
  res.json({ total: items.length, items, templates: items });
}

function createTrialPackTemplateHandler(req: { body?: unknown }, res: Response): void {
  const parsed = createTrialPackTemplate(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: "bad_request", message: parsed.message });
    return;
  }
  res.status(201).json({ ok: true, ...parsed.template, template: parsed.template });
}

function patchTrialPackTemplateHandler(
  req: { params: { id?: string }; body?: unknown },
  res: Response
): void {
  const id = positiveId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  const parsed = updateTrialPackTemplate(id, req.body);
  if (!parsed.ok) {
    if (parsed.missing) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.status(400).json({ error: "bad_request", message: parsed.message });
    return;
  }
  res.json({ ok: true, ...parsed.template, template: parsed.template });
}

function deleteTrialPackTemplateHandler(req: { params: { id?: string } }, res: Response): void {
  const id = positiveId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  if (!deleteTrialPackTemplate(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ ok: true });
}

function listUserTrialPacksHandler(
  req: { params: { id?: string } },
  res: Response
): void {
  const id = positiveUserId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  if (!userExists(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const items = listUserTrialPacks(id);
  res.json({
    userId: id,
    total: items.length,
    activeCount: items.filter((item) => item.active).length,
    items,
    packs: items,
  });
}

function parseGrantedStatus(raw: unknown): GrantedPackStatusFilter | null {
  if (raw === undefined || raw === null || raw === "") return "all";
  const value = String(raw);
  if (value === "all" || value === "active" || value === "exhausted" || value === "expired" || value === "revoked") {
    return value;
  }
  return null;
}

/** 解析即将到期开关：expiring=1 或 expiringDays=3；缺省关闭。非法值返回 null。 */
function parseExpiringFilter(query: { expiring?: unknown; expiringDays?: unknown } | undefined): boolean | null {
  let on = false;
  const rawExpiring = query?.expiring;
  if (rawExpiring !== undefined && rawExpiring !== null && rawExpiring !== "") {
    const value = String(rawExpiring).trim().toLowerCase();
    if (value === "1" || value === "true") on = true;
    else if (value === "0" || value === "false") on = false;
    else return null;
  }
  const rawDays = query?.expiringDays;
  if (rawDays !== undefined && rawDays !== null && rawDays !== "") {
    if (String(rawDays).trim() !== "3") return null;
    on = true;
  }
  return on;
}

function listTrialPacksByQueryHandler(
  req: {
    query?: {
      userId?: unknown;
      status?: unknown;
      q?: unknown;
      templateId?: unknown;
      expiring?: unknown;
      expiringDays?: unknown;
      limit?: unknown;
      offset?: unknown;
    };
  },
  res: Response
): void {
  const rawUserId = req.query?.userId;
  if (rawUserId === undefined || rawUserId === null || rawUserId === "") {
    const status = parseGrantedStatus(req.query?.status);
    if (!status) {
      res.status(400).json({ error: "bad_request", message: "status 无效" });
      return;
    }
    const expiring = parseExpiringFilter(req.query);
    if (expiring === null) {
      res.status(400).json({ error: "bad_request", message: "expiring 无效" });
      return;
    }
    let templateId: number | undefined;
    if (req.query?.templateId !== undefined && req.query.templateId !== null && req.query.templateId !== "") {
      const parsed = positiveId(req.query.templateId);
      if (parsed === null) {
        res.status(400).json({ error: "bad_request", message: "templateId 无效" });
        return;
      }
      templateId = parsed;
    }
    const { limit, offset } = pageParams(req.query || {});
    const listed = listGrantedTrialPacks({
      status,
      q: String(req.query?.q || ""),
      templateId,
      expiring,
      limit,
      offset,
    });
    res.json(listed);
    return;
  }
  const id = positiveUserId(rawUserId);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "userId required" });
    return;
  }
  if (!userExists(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const items = listUserTrialPacks(id);
  res.json({
    userId: id,
    total: items.length,
    activeCount: items.filter((item) => item.active).length,
    items,
    packs: items,
  });
}

/** 挂到已鉴权的 adminRouter 上。 */
export function attachAdminPlanRoutes(router: IRouter): void {
  router.patch("/users/:id/plan", patchUserPlanHandler);
  router.get("/plan-limits", getPlanLimitsHandler);
  router.patch("/plan-limits", patchPlanLimitsHandler);
  router.get("/trial-pack-config", getTrialPackConfigHandler);
  router.put("/trial-pack-config", putTrialPackConfigHandler);
  router.patch("/trial-pack-config", putTrialPackConfigHandler);
  router.get("/trial-pack-templates", listTrialPackTemplatesHandler);
  router.post("/trial-pack-templates", createTrialPackTemplateHandler);
  router.patch("/trial-pack-templates/:id", patchTrialPackTemplateHandler);
  router.delete("/trial-pack-templates/:id", deleteTrialPackTemplateHandler);
  router.post("/users/:id/trial-packs", grantUserTrialPackHandler);
  router.get("/users/:id/trial-packs", listUserTrialPacksHandler);
  router.get("/trial-packs", listTrialPacksByQueryHandler);
}
