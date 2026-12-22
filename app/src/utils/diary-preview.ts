function comparableText(text: string): string {
  return text.replace(/\s+/g, "").replace(/[。.!！?？…]+$/, "");
}

export function distinctDiarySummary(title: string, summary: string): string {
  const titleText = comparableText(title);
  const summaryText = comparableText(summary);
  if (!summaryText || summaryText === titleText) return "";

  // 同步时摘要取正文首段的前 100 个字符，可能比同一句标题更短。
  if (summary.length === 100 && titleText.startsWith(summaryText)) return "";

  return summary;
}
