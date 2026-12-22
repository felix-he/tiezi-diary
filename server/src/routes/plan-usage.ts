/** GET /api/me/plan-usage：登录用户当日档位剩余。 */
import { Router } from "express";
import { authRequired, type AuthedRequest } from "../auth";
import { clientPlanUsageResponse } from "../plan-service";

export const planUsageRouter = Router();
planUsageRouter.use(authRequired);

function isClientUsageResponse(value: unknown): value is ReturnType<typeof clientPlanUsageResponse> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.plan !== "string") return false;
  const photos = v.photos;
  const body = v.body;
  if (!photos || typeof photos !== "object" || Array.isArray(photos)) return false;
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const p = photos as Record<string, unknown>;
  const b = body as Record<string, unknown>;
  const numOrNull = (x: unknown) => x === null || typeof x === "number";
  return (
    numOrNull(p.limit) &&
    typeof p.used === "number" &&
    numOrNull(p.remaining) &&
    typeof b.saveUsed === "boolean" &&
    numOrNull(b.rewriteLimit) &&
    typeof b.rewriteUsed === "number" &&
    numOrNull(b.rewriteRemaining)
  );
}

planUsageRouter.get("/", (req: AuthedRequest, res) => {
  const uid = req.auth!.uid;
  const payload = clientPlanUsageResponse(uid);
  if (!isClientUsageResponse(payload)) {
    res.status(500).json({ error: "internal", message: "invalid usage snapshot" });
    return;
  }
  res.json(payload);
});