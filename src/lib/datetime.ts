const FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hour12: false,
});

/** "2026-12-12 17:56 PKT": always an explicit zone so audit times are never mistaken for UTC. */
export function stampPkt(d: Date): string {
  const p = Object.fromEntries(FMT.formatToParts(d).map((x) => [x.type, x.value]));
  const hour = p.hour === "24" ? "00" : p.hour;
  return `${p.year}-${p.month}-${p.day} ${hour}:${p.minute} PKT`;
}

/** "2026-12-12" in Pakistan time (date-only values the user typed are stored at UTC midnight/end-of-day, so format them in UTC). */
export function dayPkt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const DAY_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's calendar date in office (Pakistan) time as "YYYY-MM-DD". Attendance days are plain dates, never UTC instants. */
export function todayPkt(now: Date = new Date()): string {
  return DAY_FMT.format(now);
}

/** "YYYY-MM" of a "YYYY-MM-DD" day. */
export function monthOfDay(day: string): string {
  return day.slice(0, 7);
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The N most recent months ending with the current office month, newest first. */
export function recentMonths(count: number, now: Date = new Date()): string[] {
  const [y, m] = monthOfDay(todayPkt(now)).split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const idx = y * 12 + (m - 1) - i;
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
  });
}

/** First day (inclusive) and first day of the next month (exclusive) as UTC-midnight dates, for @db.Date columns. */
export function monthBounds(month: string): { from: Date; to: Date } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

const TIME_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hour12: false });

/** "09:05" in office (Pakistan) time, or an em dash when there is no time. */
export function timePkt(d: Date | null | undefined): string {
  if (!d) return "—";
  return TIME_FMT.format(d).replace(/^24:/, "00:");
}

/** "8h 25m" between check-in and check-out, or null when either is missing or the order is impossible. */
export function workedText(from: Date | null | undefined, to: Date | null | undefined): string | null {
  if (!from || !to || to.getTime() < from.getTime()) return null;
  const mins = Math.round((to.getTime() - from.getTime()) / 60_000);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}
