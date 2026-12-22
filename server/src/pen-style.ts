export const PEN_STYLE_LABELS = {
  gentle: "温柔搭子",
  sharp: "毒舌教练",
  quiet: "安静记录",
};

export type PenStyle = keyof typeof PEN_STYLE_LABELS;

export function parsePenStyle(value: unknown): PenStyle | undefined {
  const style = typeof value === "string" ? value.trim() : "";
  return Object.hasOwn(PEN_STYLE_LABELS, style) ? style as PenStyle : undefined;
}

export function normalizePenStyle(value: unknown): PenStyle {
  return parsePenStyle(value) ?? "gentle";
}
