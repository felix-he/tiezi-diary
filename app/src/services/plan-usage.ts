/** 拉取服务端当日档位剩余。 */
import { apiRequest, isRecord } from "@/services/api";

export type PlanUsageState = {
  plan: string;
  expiresAt: string | null;
  photos: {
    limit: number | null;
    used: number;
    remaining: number | null;
  };
  body: {
    saveUsed: boolean;
    rewriteLimit: number | null;
    rewriteUsed: number;
    rewriteRemaining: number | null;
  };
};

function isPlanUsageState(value: unknown): value is PlanUsageState {
  if (!isRecord(value)) return false;
  const photos = value.photos;
  const body = value.body;
  if (!isRecord(photos) || !isRecord(body)) return false;
  const numOrNull = (x: unknown) => x === null || typeof x === "number";
  return (
    typeof value.plan === "string" &&
    (value.expiresAt === null || typeof value.expiresAt === "string") &&
    numOrNull(photos.limit) &&
    typeof photos.used === "number" &&
    numOrNull(photos.remaining) &&
    typeof body.saveUsed === "boolean" &&
    numOrNull(body.rewriteLimit) &&
    typeof body.rewriteUsed === "number" &&
    numOrNull(body.rewriteRemaining)
  );
}

export async function fetchPlanUsage(): Promise<PlanUsageState | null> {
  try {
    return await apiRequest({
      path: "/api/me/plan-usage",
      method: "GET",
      validate: isPlanUsageState,
    });
  } catch {
    return null;
  }
}