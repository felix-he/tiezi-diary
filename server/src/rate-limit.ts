/**
 * 进程内内存限流。key = `{scope}:{openid}`（无 auth 时退化为 IP）。
 * 重启清零；须在 `authRequired` 之后挂载才能按用户计次。
 */
import type { NextFunction, Request, Response } from "express";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/** 单测用：避免同进程多用例累加 talk 限流。 */
export function resetRateLimitBuckets(): void {
  buckets.clear();
}

/** 简易滑动窗口：key = openid:scope */
export function rateLimit(opts: { scope: string; limit: number; windowMs: number }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const auth = (req as { auth?: { openid?: string } }).auth;
    const id = auth?.openid || req.ip || "anon";
    const key = `${opts.scope}:${id}`;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now >= b.resetAt) {
      b = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    if (b.count > opts.limit) {
      res.status(429).json({
        error: "rate_limited",
        message: "铁子忙不过来，稍后再试",
        retryAfterMs: b.resetAt - now,
      });
      return;
    }
    next();
  };
}
