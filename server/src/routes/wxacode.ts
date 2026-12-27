/** GET /api/wxacode：鉴权后取微信无限小程序码。 */
import { Router } from "express";
import { authRequired, type AuthedRequest } from "../auth";
import { logEvent, sanitizeError } from "../logger";
import { getUnlimitedWxaCode } from "../wx";

export const wxacodeRouter = Router();
wxacodeRouter.use(authRequired);
wxacodeRouter.get("/", async (req: AuthedRequest, res) => {
  try {
    const scene = String(req.query.scene || "");
    const page = req.query.page ? String(req.query.page) : undefined;
    if (!scene) {
      res.status(400).json({ error: "bad_request", message: "scene required" });
      return;
    }
    const buf = await getUnlimitedWxaCode({ scene, page });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(buf);
  } catch (e) {
    logEvent("error", "wx_api_fail", { api: "wxacode", uid: req.auth?.uid, error: sanitizeError(e) });
    const status = (e as { status?: number }).status || 502;
    res.status(status).json({
      error: "wxacode_failed",
      kind: (e as { kind?: string }).kind || "upstream",
      message: e instanceof Error ? e.message : "wxacode failed",
    });
  }
});
