/** 将少量样例 Markdown 写入已配置的本机 mock 账号，保留已有日记。 */
import { loginWithCode } from "../src/auth";
import { addDaysYmd, shanghaiYmd } from "../src/admin-time";
import { config } from "../src/config";
import { closeDb, ensureDb } from "../src/db";
import { getJournalDocument, saveJournalDocument } from "../src/journal-service";

const samples = [
  "# 今天的深蹲\n\n六十公斤做了四组，最后一组稳住了。",
  "# 拉练\n\n做了划船和弯举。记录一下，下次试试慢一点。",
  "# 训练后散步\n\n走回家时把今天的训练复盘了一遍。",
];

/** 只在固定 mock 身份下填充缺少日记的示例日期。 */
async function main(): Promise<void> {
  if (!config.mockWx || !config.mockWxOpenid.startsWith("mock_")) {
    throw new Error("请先配置本机 MOCK_WX=1 和固定 MOCK_WX_OPENID");
  }
  await ensureDb();
  try {
    const { uid } = await loginWithCode("dev-seed-journal");
    const today = shanghaiYmd();
    samples.forEach((markdown, offset) => {
      const threadId = addDaysYmd(today, -offset);
      const thread = { userId: uid, threadId };
      if (getJournalDocument(thread)) return;
      saveJournalDocument({ ...thread, operationId: "dev-seed-" + threadId, expectedRevision: 0, draftRevision: 0 },
        { markdown, photoRefs: [], sourceMessageIds: [] });
    });
    console.log("样例日记已就绪。请用相同 mock 账号登录。");
  } finally {
    closeDb();
  }
}

void main().catch((error) => {
  process.exitCode = 1;
  console.error(error instanceof Error ? error.message : error);
});
