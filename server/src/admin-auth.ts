/**
 * 管理后台鉴权：独立 ADMIN_TOKEN，不走 JWT / openid。
 */
import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config";

function tokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function readBearer(req: Request): string {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return "";
}

export function adminTokenConfigured(): boolean {
  return Boolean(config.adminToken);
}

export function adminTokenMatches(provided: string): boolean {
  const expected = config.adminToken;
  if (!expected || !provided) return false;
  return tokenEquals(provided, expected);
}

/** Express 中间件：未配置 503；缺/错 token 401。 */
export function adminRequired(req: Request, res: Response, next: NextFunction): void {
  if (!adminTokenConfigured()) {
    res.status(503).json({ error: "misconfigured", message: "ADMIN_TOKEN missing" });
    return;
  }
  const token = readBearer(req);
  if (!token || !adminTokenMatches(token)) {
    res.status(401).json({ error: "unauthorized", message: "invalid admin token" });
    return;
  }
  next();
}
