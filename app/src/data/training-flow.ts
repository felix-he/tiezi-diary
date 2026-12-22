/** 日记页面使用的上海业务日展示格式。 */
import { pad2, weekdayLabel } from "@/domain/date";

const MONTH_EN = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

const CN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"] as const;

/** 将日期中的月和日转成中文数字。 */
function cnNumber(value: number): string {
  if (value <= 10) return value === 10 ? "十" : CN_DIGITS[value];
  if (value < 20) return `十${CN_DIGITS[value - 10]}`;
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${CN_DIGITS[tens]}十${ones ? CN_DIGITS[ones] : ""}`;
}
/** 格式化传入的业务日，保留界面需要的月份键。 */
export function dateFacts(input = new Date()) {
  const year = input.getFullYear();
  const month = input.getMonth() + 1;
  const day = input.getDate();
  return {
    occurredAt: input.toISOString(),
    dateCN: `${cnNumber(month)}月${cnNumber(day)}日`,
    dateDisplay: `${month}月${day}日 · ${weekdayLabel(`${year}-${pad2(month)}-${pad2(day)}`)}`,
    monthKey: `${year}-${pad2(month)}`,
    monthLabel: `${month}月`,
    monthEn: MONTH_EN[month - 1],
  };
}
