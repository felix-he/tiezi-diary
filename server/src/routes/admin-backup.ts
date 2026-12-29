/** 管理端 SQLite 备份状态查询与手动热备。 */
import type { IRouter, Request, Response } from "express";
import { readBackupStatus, runDatabaseBackup, verifyBackupFile } from "../backup";

/** 列出配置目录中的备份，不写盘。 */
function getBackupHandler(_req: Request, res: Response): void {
  res.json(readBackupStatus());
}

/** 立即热备到配置目录；关闭自动备份时仍允许手动备份。 */
async function postBackupHandler(_req: Request, res: Response): Promise<void> {
  try {
    const result = await runDatabaseBackup();
    if (!verifyBackupFile(result.path)) {
      res.status(500).json({ error: "internal", message: "备份校验失败" });
      return;
    }
    res.json({ ok: true, file: result.file, size: result.size, verified: true });
  } catch {
    res.status(500).json({ error: "internal", message: "备份失败" });
  }
}

/** 挂到已鉴权的 adminRouter 上。 */
export function attachAdminBackupRoutes(router: IRouter): void {
  router.get("/backup", getBackupHandler);
  router.post("/backup", (req, res) => {
    void postBackupHandler(req, res);
  });
}
