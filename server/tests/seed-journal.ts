/** 管理后台测试用的当前版 Markdown 日记种子。 */
import { getDb, nowIso } from "../src/db";
import { publishJournalSnapshot } from "../src/journal-service";

/** 通过和用户保存相同的事务写入正式 Markdown。 */
export function seedJournal(userId: number, threadId: string, markdown = "# 训练日记", photo = false) {
  return getDb().transaction(() => {
    const photoRefs = photo ? ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"] : [];
    const sourceMessageIds: string[] = [];
    if (photo) {
      const ref = photoRefs[0];
      getDb().prepare("INSERT INTO journal_media VALUES(?,?,?,?,?)").run(ref, userId, threadId, Buffer.from([1]), nowIso());
      const message = getDb().prepare(
        "INSERT INTO chat_messages(user_id,thread_id,operation_id,role,content,photo_refs_json,created_at) VALUES(?,?,?,'user','照片',?,?)",
      ).run(userId, threadId, "seed", JSON.stringify(photoRefs), nowIso());
      sourceMessageIds.push(String(message.lastInsertRowid));
    }
    return publishJournalSnapshot({ userId, threadId }, { markdown, sourceMessageIds, photoRefs });
  });
}
