/** 管理端已发放体验包的撤销与硬删除。 */
import type { IRouter, Response } from "express";
import { deleteTrialPack, revokeTrialPack } from "../billing/trial-packs";
import { positiveId } from "./admin-query";

/** 撤销体验包；重复撤销仍返回 200。 */
function revokeTrialPackHandler(
  req: { params: { id?: string }; body?: { reason?: unknown } },
  res: Response
): void {
  const id = positiveId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  const reason = req.body?.reason == null ? "" : String(req.body.reason);
  const result = revokeTrialPack(id, reason);
  if (!result) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ ok: true, alreadyRevoked: result.alreadyRevoked, pack: result.pack });
}

/** 硬删除体验包，费用账本行保留。 */
function deleteTrialPackHandler(req: { params: { id?: string } }, res: Response): void {
  const id = positiveId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "bad_request", message: "id required" });
    return;
  }
  if (!deleteTrialPack(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ ok: true });
}

/** 挂到已鉴权的 adminRouter 上。 */
export function attachAdminTrialPackRoutes(router: IRouter): void {
  router.post("/trial-packs/:id/revoke", revokeTrialPackHandler);
  router.delete("/trial-packs/:id", deleteTrialPackHandler);
}
