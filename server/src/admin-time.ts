/** 管理后台日历窗口：一律 Asia/Shanghai，避免 UTC 把「今日」错切一天。 */

export function shanghaiYmd(d = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(d);
}

export function addDaysYmd(ymd: string, delta: number): string {
  const utc = new Date(`${ymd}T00:00:00+08:00`);
  utc.setUTCDate(utc.getUTCDate() + delta);
  return shanghaiYmd(utc);
}

export function ymdRangeInclusive(endYmd: string, days: number): string[] {
  const n = Math.max(1, days);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDaysYmd(endYmd, -i));
  return out;
}

/** 上海日历日 00:00 对应的 ISO，用于 users.created_at 比较。 */
export function shanghaiStartIso(ymd: string): string {
  return new Date(`${ymd}T00:00:00+08:00`).toISOString();
}

/** ISO 时刻对应的上海日历日；禁止对 UTC 字符串截取前 10 位当日。 */
export function shanghaiYmdFromIso(iso: string): string {
  const d = new Date(String(iso || ""));
  if (Number.isNaN(d.getTime())) return "";
  return shanghaiYmd(d);
}

/** 距下一次上海时区整点的毫秒。恰好等于该时刻则排到次日。 */
export function msUntilNextShanghaiHour(hour: number, now = new Date()): number {
  const h = Math.min(23, Math.max(0, Math.floor(hour)));
  const hh = String(h).padStart(2, "0");
  const ymd = shanghaiYmd(now);
  let target = new Date(`${ymd}T${hh}:00:00+08:00`);
  if (now.getTime() >= target.getTime()) {
    target = new Date(`${addDaysYmd(ymd, 1)}T${hh}:00:00+08:00`);
  }
  return Math.max(0, target.getTime() - now.getTime());
}
