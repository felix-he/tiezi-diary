/** 账号偏好由登录身份持久化，铁子写作时读取同一份设置。 */
import { Router } from "express";
import { authRequired, type AuthedRequest } from "../auth";
import { getDb } from "../db";
import { parsePenStyle } from "../pen-style";

export const meRouter = Router();
meRouter.use(authRequired);

/** 校验笔风枚举并保存到账号。 */
meRouter.put("/preferences", (req: AuthedRequest, res) => {
  const penStyle = parsePenStyle(req.body?.penStyle);
  if (!penStyle) {
    res.status(422).json({ error: "invalid_pen_style" });
    return;
  }
  getDb().prepare("UPDATE users SET pen_style=? WHERE id=?").run(penStyle, req.user!.id);
  res.json({ ok: true, penStyle });
});
