/**
 * 管理后台 API。除 /login 外均需 ADMIN_TOKEN。
 */
import { Router } from "express";
import { adminRequired, adminTokenConfigured, adminTokenMatches } from "../admin-auth";
import { addDaysYmd, shanghaiYmd } from "../admin-time";
import { summarizeAiCalls } from "../ai-metrics";
import {
  loadWxAdminSnapshot,
  wxAnalyticsConfigured,
  wxAnalyticsEmptyReason,
} from "../wx-analytics";
import { adminEntriesRouter } from "./admin-entries";
import { attachAdminBackupRoutes } from "./admin-backup";
import { attachAdminFeedbackRoutes } from "./admin-feedback";
import { attachAdminOpsRoutes } from "./admin-ops";
import { attachAdminPlanRoutes } from "./admin-plan";
import { attachAdminTrialPackRoutes } from "./admin-trial-packs";

export const adminRouter = Router();

adminRouter.post("/login", (req, res) => {
  if (!adminTokenConfigured()) {
    res.status(503).json({ error: "misconfigured", message: "ADMIN_TOKEN missing" });
    return;
  }
  const token = String(req.body?.token || "").trim();
  if (!adminTokenMatches(token)) {
    res.status(401).json({ error: "unauthorized", message: "invalid admin token" });
    return;
  }
  res.json({ ok: true });
});

adminRouter.use(adminRequired);
adminRouter.use("/entries", adminEntriesRouter);

attachAdminOpsRoutes(adminRouter);
attachAdminFeedbackRoutes(adminRouter);
attachAdminPlanRoutes(adminRouter);
attachAdminTrialPackRoutes(adminRouter);
attachAdminBackupRoutes(adminRouter);

adminRouter.get("/ai", (req, res) => {
  const range = String(req.query.range || "7");
  res.json(summarizeAiCalls(range));
});

/** 微信统计；缺凭据或远端失败时降级为空数据，不抛错。 */
adminRouter.get("/wx", async (req, res) => {
  const range = String(req.query.range || "7") === "30" ? "30" : "7";
  const configured = wxAnalyticsConfigured();
  const emptyReason = wxAnalyticsEmptyReason();
  try {
    const snap = await loadWxAdminSnapshot(range);
    res.json({ ...snap, configured, unconfigured: !configured, emptyReason });
  } catch {
    const today = shanghaiYmd();
    const yesterday = addDaysYmd(today, -1);
    res.json({
      range: range === "30" ? 30 : 7,
      yesterday: { date: yesterday, visitUv: null, visitUvNew: null, visitPv: null, sessionCnt: null, stayTimeUv: null, stayTimeSession: null, visitDepth: null },
      trend: [],
      portrait: null,
      retain: null,
      degraded: true,
      configured,
      unconfigured: !configured,
      emptyReason,
    });
  }
});
