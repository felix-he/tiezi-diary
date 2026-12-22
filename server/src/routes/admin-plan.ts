/** 管理端账号档位：用户换档与日常/勤练数字配置。 */
import type { IRouter, Response } from "express";
import { getDb } from "../db";
import { isPlanKind, type PlanKind } from "../plans";
import {
  parseAdminTierLimitsBody,
  readAdminTierLimits,
  writeAdminTierLimits,
} from "../plan-tier-config";
import { adminUserPlanFields, setUserPlan } from "../plan-service";

function parseExpiresAt(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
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
  if (!isPlanKind(planRaw)) {
    res.status(400).json({ error: "bad_request", message: "plan must be daily, train, or own" });
    return;
  }
  const plan = planRaw as PlanKind;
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

function getPlanLimitsHandler(_req: unknown, res: Response): void {
  res.json(readAdminTierLimits());
}

function patchPlanLimitsHandler(req: { body?: unknown }, res: Response): void {
  const parsed = parseAdminTierLimitsBody(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: "bad_request", message: parsed.message });
    return;
  }
  const limits = writeAdminTierLimits(parsed.value);
  res.json({ ok: true, limits });
}

/** 挂到已鉴权的 adminRouter 上。 */
export function attachAdminPlanRoutes(router: IRouter): void {
  router.patch("/users/:id/plan", patchUserPlanHandler);
  router.get("/plan-limits", getPlanLimitsHandler);
  router.patch("/plan-limits", patchPlanLimitsHandler);
}