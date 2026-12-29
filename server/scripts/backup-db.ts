/** 手动触发一次 SQLite 在线热备：npm run backup */
import { closeDb, ensureDb } from "../src/db";
import { runDatabaseBackup } from "../src/backup";

async function main(): Promise<void> {
  await ensureDb();
  try {
    const result = await runDatabaseBackup();
    console.log(`[backup] ${result.path} (${result.size} bytes)`);
  } finally {
    closeDb();
  }
}

main().catch((error) => {
  console.error("[backup] failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
