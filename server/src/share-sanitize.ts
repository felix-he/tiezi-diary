/** 将日记文字安全插入分享图 HTML。 */

/** 转义文本与属性中有语义的 HTML 字符。 */
export function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
