export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function pct(n) {
  if (!n && n !== 0) return "—";
  return `${Math.round(Number(n) * 1000) / 10}%`;
}
