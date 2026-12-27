/** 处理微信登录和账号资料。 */
import { Router } from "express";
import { authRequired, loginWithCode, type AuthedRequest } from "../auth";
import { getDb } from "../db";
import { logEvent, sanitizeError } from "../logger";

export const authRouter = Router();

/** 校验小程序登录码并签发账号令牌。 */
authRouter.post("/login", async (req, res) => {
  try {
    const code = String(req.body?.code || "");
    if (!code) {
      res.status(400).json({ error: "bad_request", message: "code required" });
      return;
    }
    const installId = typeof req.body?.installId === "string" ? req.body.installId.trim() : undefined;
    const result = await loginWithCode(code, installId);
    res.json(result);
  } catch (e) {
    logEvent("error", "wx_api_fail", { api: "login", error: sanitizeError(e) });
    const status = (e as { status?: number }).status || 500;
    res.status(status).json({
      error: "login_failed",
      message: e instanceof Error ? e.message : "login failed",
    });
  }
});

export const userRouter = Router();

/** 返回当前账号可编辑的资料。 */
userRouter.get("/profile", authRequired, (req: AuthedRequest, res) => {
  const u = req.user!;
  res.json({
    uid: u.id,
    openid: u.openid,
    nick: u.nickname || "铁子",
    years: u.years,
    goal: u.goal,
    avatar: u.avatar,
    onboarded: Boolean(u.onboarded),
  });
});

/** 更新用户资料，保留已经完成的引导状态。 */
userRouter.put("/profile", authRequired, (req: AuthedRequest, res) => {
  const nick = String(req.body?.nick ?? req.user!.nickname);
  const years = String(req.body?.years ?? req.user!.years);
  const goal = String(req.body?.goal ?? req.user!.goal);
  const avatar = String(req.body?.avatar ?? req.user!.avatar);
  const flagOn = req.body?.onboarded === true;
  const onboarded = flagOn ? 1 : Number(req.user!.onboarded) || 0;
  getDb()
    .prepare("UPDATE users SET nickname = ?, years = ?, goal = ?, avatar = ?, onboarded = ? WHERE id = ?")
    .run(nick, years, goal, avatar, onboarded, req.user!.id);
  res.json({ ok: true, nick, years, goal, avatar, onboarded: Boolean(onboarded) });
});
