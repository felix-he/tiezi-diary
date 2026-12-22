/**
 * 意见反馈 API。
 * 须 JWT；按 openid 10 分钟 8 次；正文 trim 后 1–500 字，contact 选填截断 64。
 */
import { Router } from "express";
import { authRequired, type AuthedRequest } from "../auth";
import { getDb, nowIso } from "../db";
import { rateLimit } from "../rate-limit";

export const FEEDBACK_TYPES = ["bug", "feature", "other"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const FEEDBACK_CONTENT_MAX = 500;
export const FEEDBACK_CONTACT_MAX = 64;

function isFeedbackType(value: string): value is FeedbackType {
  return (FEEDBACK_TYPES as readonly string[]).includes(value);
}

export const feedbackRouter = Router();
feedbackRouter.use(authRequired);

feedbackRouter.post(
  "/",
  rateLimit({ scope: "feedback", limit: 8, windowMs: 10 * 60_000 }),
  (req: AuthedRequest, res) => {
    // 校验顺序：type 白名单 → content 非空/长度 → INSERT feedback
    const type = String(req.body?.type || "").trim();
    const content = String(req.body?.content || "").trim();
    const contact = String(req.body?.contact || "")
      .trim()
      .slice(0, FEEDBACK_CONTACT_MAX);

    if (!isFeedbackType(type)) {
      res.status(400).json({ error: "bad_request", message: "type required" });
      return;
    }
    if (!content) {
      res.status(400).json({ error: "bad_request", message: "content required" });
      return;
    }
    if (content.length > FEEDBACK_CONTENT_MAX) {
      res.status(400).json({ error: "bad_request", message: "content too long" });
      return;
    }

    const ts = nowIso();
    const info = getDb()
      .prepare(
        `INSERT INTO feedback (user_id, type, content, contact, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, type, content, contact, ts);

    res.status(201).json({ ok: true, id: info.lastInsertRowid });
  }
);
