/** 日期字符串与训练日统计。 */
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 将日期中的数字补为两位。 */
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 将业务日期对象转换成可排序的日期键。 */
export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 使用上海时区确定训练日，忽略设备的本地时区。 */
export function shanghaiDate(now = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 返回设备当前的自然日期键。 */
export function todayStr(): string {
  return formatDate(new Date());
}

/** 将已校验的日期键转成业务日期计算所需的日历对象。 */
export function parseDate(date: string): Date {
  const [y, m, day] = date.split("-").map(Number);
  return new Date(y, m - 1, day);
}

/** 返回日期对应的中文星期。 */
export function weekdayLabel(date: string): string {
  return WEEKDAYS[parseDate(date).getDay()];
}

/** 按日历日移动，保留设备时区夏令时下的正确日期。 */
export function addDays(date: string, delta: number): string {
  const d = parseDate(date);
  d.setDate(d.getDate() + delta);
  return formatDate(d);
}

/** 相对周一的第几天：周一 0，周日 6（周日归入上周一所在自然周）。 */
function daysFromMonday(dateKey: string): number {
  const day = parseDate(dateKey).getDay();
  return (day + 6) % 7;
}

/** 返回业务日所在自然周的星期一。 */
export function mondayOfWeekContaining(dateKey: string): string {
  return addDays(dateKey, -daysFromMonday(dateKey));
}

/** 筛选本周且只保留每个日期的一次记录。 */
function distinctDateKeysInWeek(
  dateKeys: readonly string[],
  weekMonday: string,
): Set<string> {
  const weekEnd = addDays(weekMonday, 6);
  const inWeek = new Set<string>();
  for (const key of dateKeys) {
    if (key >= weekMonday && key <= weekEnd) inWeek.add(key);
  }
  return inWeek;
}

/** 本周已保存训练的不同本地日数（草稿不计；同天多篇算一练）。 */
export function weeklySavedPracticeCount(
  savedDateKeys: readonly string[],
  todayKey: string = todayStr(),
): number {
  const weekMonday = mondayOfWeekContaining(todayKey);
  return distinctDateKeysInWeek(savedDateKeys, weekMonday).size;
}

/** 周一到周日共 7 个点：该日有已保存日记则为 true。 */
export function weeklySavedPracticeDots(
  savedDateKeys: readonly string[],
  todayKey: string = todayStr(),
): readonly boolean[] {
  const weekMonday = mondayOfWeekContaining(todayKey);
  const inWeek = distinctDateKeysInWeek(savedDateKeys, weekMonday);
  return Array.from({ length: 7 }, (_, index) => inWeek.has(addDays(weekMonday, index)));
}

/** 生成设计样例中的训练次数印章文案。 */
export function formatWeeklyPracticeSealText(practiceCount: number): string {
  return `第 ${practiceCount} 练`;
}

/** 连续天数：有今天则从今天往回；否则从最近一篇往回。 */
export function computeStreak(dates: string[], today = todayStr()): number {
  const set = new Set(dates);
  if (!set.size) return 0;
  let cursor = set.has(today) ? today : addDays(today, -1);
  if (!set.has(cursor)) {
    const sorted = [...set].sort();
    cursor = sorted[sorted.length - 1];
  }
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}
