/** 分享图的缩略照片与截图比例。 */
import Jimp from "jimp";
import { durationFields, logEvent, sanitizeError, SLOW_MEDIA_MS } from "./logger";

/** 分享卡截图 DPR；嵌入缩图按此边长，避免 1280 原图进 HTML。 */
export const SHARE_SHOT_DPR = 1.5;

/** 分享卡宽 686 CSS 像素，主图和缩略条按 750 宽设计稿等比换算。 */
export const SHARE_PHOTO_WIDTH = {
  hero: (500 / 750) * 686,
  strip: (233 / 750) * 686,
};

/** 缩到展示边乘 DPR，再编码为内嵌 JPEG。 */
export async function thumbForShare(
  photo: Buffer,
  cssPx: number,
  dpr = SHARE_SHOT_DPR
): Promise<string> {
  const started = Date.now();
  try {
    const edge = Math.max(1, Math.round(cssPx * dpr));
    const image = await Jimp.read(photo);
    if (Math.max(image.getWidth(), image.getHeight()) > edge) {
      image.scaleToFit(edge, edge);
    }
    image.quality(70);
    const buf = await image.getBufferAsync(Jimp.MIME_JPEG);
    logEvent("info", "journal_photo_thumb", durationFields(Date.now() - started, SLOW_MEDIA_MS));
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch (error) {
    logEvent("warn", "journal_photo_fail", {
      error: sanitizeError(error), ...durationFields(Date.now() - started, SLOW_MEDIA_MS),
    });
    throw error;
  }
}
