/** 从当前正式 Markdown 快照生成私有分享图。 */
import { journalPhoto } from "./journal-media";
import { canReuseJournalDocument, getJournalDocumentById, JournalError, type JournalDocument } from "./journal-service";
import { SHARE_PHOTO_WIDTH, thumbForShare } from "./image-resize";
import { durationFields, logEvent, sanitizeError, SLOW_MEDIA_MS } from "./logger";
import { escapeHtml } from "./share-sanitize";
import { inferJournalListTitle } from "./markdown-diary";
import { screenshotShareCard } from "./share-screenshot";

type ShareLayout = "hero" | "strip";

/** Markdown 以文本节点进入 HTML，图片只来自服务端读取的已发布附件。 */
async function renderJournalCard(document: JournalDocument, layout: ShareLayout): Promise<string> {
  const lead = /^#[ \t]+(.+)(?:\r?\n|$)/.exec(document.markdown);
  const raw = lead ? document.markdown.slice(lead[0].length) : document.markdown;
  const title = lead?.[1].trim() || document.title?.trim() || inferJournalListTitle(raw) || "训练日记";
  const text = raw.split(/\r?\n/).map((line) => line
    .replace(/^#{1,6}[ \t]+/, "")
    .replace(/^\s*[-*+][ \t]+/, "• ")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1"),
  ).join("\n").trim();
  const excerpt = Array.from(text);
  const quote = excerpt.length > 1300 ? excerpt.slice(0, 1300).join("") + "…" : text;
  const photos = await Promise.all(document.photoRefs.slice(0, layout === "hero" ? 1 : 3).map(async (ref) => {
    const jpeg = await thumbForShare(Buffer.from(journalPhoto(document.userId, ref)), SHARE_PHOTO_WIDTH[layout]);
    return '<img alt="" src="' + jpeg + '">';
  }));
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">' +
    '<style>body{margin:0;background:#f8f0e4;color:#2f241a;font-family:system-ui,sans-serif}#share-card{width:686px;padding:44px;box-sizing:border-box;background:#f8f0e4}header{color:#7c5434;font-size:16px}h1{font-size:38px;margin:16px 0 20px;overflow-wrap:anywhere}.photos-hero{margin-bottom:22px}.photos-hero img{width:100%;height:auto;display:block;border-radius:6px}.photos-strip{display:flex;gap:10px;align-items:flex-start;margin-bottom:22px}.photos-strip img{width:0;flex:1;min-width:0;height:auto;display:block;border-radius:6px}p{font-size:22px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}</style>' +
    '<article id="share-card"><header>铁子日记 · ' + escapeHtml(document.threadId) + '</header><h1>' + escapeHtml(title) + '</h1>' +
    (photos.length ? '<div class="photos-' + layout + '">' + photos.join("") + '</div>' : "") + '<p>' + escapeHtml(quote) + '</p></article>';
}

/** 鉴权后的分享只使用当前修订号，渲染中有隐去或修订也须重新确认。 */
export async function exportJournalCard(userId: number, id: number, revision: number, layout: ShareLayout): Promise<Buffer> {
  const started = Date.now();
  const document = getJournalDocumentById(userId, id);
  if (document.revision !== revision) throw new JournalError(409, "日记已更新，请刷新后再分享");
  if (!canReuseJournalDocument(document)) throw new JournalError(409, "请先修订含隐去来源的日记，再分享新版本");
  let jpeg: Buffer;
  try { jpeg = await screenshotShareCard(await renderJournalCard(document, layout)); }
  catch (error) {
    logEvent("error", "journal_share_fail", {
      uid: userId, documentId: id, layout, error: sanitizeError(error),
      ...durationFields(Date.now() - started, SLOW_MEDIA_MS),
    });
    if (error instanceof JournalError) throw error;
    throw new JournalError(503, "暂时无法生成分享图，请稍后重试");
  }
  const current = getJournalDocumentById(userId, id);
  if (!canReuseJournalDocument(current) || JSON.stringify(current) !== JSON.stringify(document)) {
    throw new JournalError(409, "日记已更新，请刷新后再分享");
  }
  logEvent("info", "journal_share", {
    uid: userId, documentId: id, layout, ...durationFields(Date.now() - started, SLOW_MEDIA_MS),
  });
  return jpeg;
}
