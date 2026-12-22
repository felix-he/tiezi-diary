/** 私有照片与账号保存在同一数据库，按不透明 ID 鉴权读取。 */
import { randomUUID } from "node:crypto";
import Jimp from "jimp";
import { getDb, nowIso } from "./db";
import { JournalError } from "./journal-service";
import { isJournalPhotoRef } from "./markdown-diary";

/** 校验图片格式，限制尺寸并重编码 JPEG 以移除嵌入元数据。 */
export async function addJournalPhoto(userId: number, file: Buffer): Promise<string> {
  let jpeg: Buffer;
  try {
    const image = await Jimp.read(file);
    if (Math.max(image.getWidth(), image.getHeight()) > 1280) image.scaleToFit(1280, 1280);
    jpeg = await image.quality(84).getBufferAsync(Jimp.MIME_JPEG);
  } catch {
    throw new JournalError(400, "请选择可读取的照片");
  }
  const ref = randomUUID();
  const db = getDb();
  const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
  db.prepare("DELETE FROM journal_media WHERE user_id=? AND thread_id IS NULL AND created_at<?").run(userId, cutoff);
  db.prepare("INSERT INTO journal_media(ref,user_id,jpeg,created_at) VALUES(?,?,?,?)").run(ref, userId, jpeg, nowIso());
  return ref;
}

/** 仅所属账号可以读取，没有将数据库照片挂载为静态目录。 */
export function journalPhoto(userId: number, ref: unknown): Uint8Array {
  const row = isJournalPhotoRef(ref) && getDb().prepare("SELECT jpeg FROM journal_media WHERE ref=? AND user_id=?")
    .get(ref, userId);
  if (!row || !(row.jpeg instanceof Uint8Array)) throw new JournalError(404, "照片不存在");
  return row.jpeg;
}
