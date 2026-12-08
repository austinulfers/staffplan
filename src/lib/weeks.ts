/**
 * Week math. A week is identified by the ISO date (YYYY-MM-DD) of its Monday.
 * Everything is computed in UTC so results never depend on the local timezone.
 */

export type WeekKey = string;

const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseDate(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isDateString(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = parseDate(s);
  return Number.isFinite(ms) && formatDate(ms) === s;
}

/** The Monday of the week containing the given date. */
export function mondayOf(date: string): WeekKey {
  const ms = parseDate(date);
  const dow = new Date(ms).getUTCDay(); // 0 = Sunday
  return formatDate(ms - ((dow + 6) % 7) * DAY);
}

export function isWeekKey(s: unknown): s is WeekKey {
  return isDateString(s) && mondayOf(s) === s;
}

export function addWeeks(week: WeekKey, n: number): WeekKey {
  return formatDate(parseDate(week) + n * 7 * DAY);
}

export function addDays(date: string, n: number): string {
  return formatDate(parseDate(date) + n * DAY);
}

/** Number of weeks from a to b (positive when b is later). */
export function weeksBetween(a: WeekKey, b: WeekKey): number {
  return Math.round((parseDate(b) - parseDate(a)) / (7 * DAY));
}

export function weekRange(start: WeekKey, count: number): WeekKey[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => addWeeks(start, i));
}

/** All weeks from `from` to `to`, inclusive. */
export function weeksInRange(from: WeekKey, to: WeekKey): WeekKey[] {
  return weekRange(from, weeksBetween(from, to) + 1);
}

export function monthOf(date: string): number {
  return Number(date.slice(5, 7)) - 1;
}

export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/** "Dec 7" */
export function fmtDay(date: string): string {
  return `${MONTHS[monthOf(date)]} ${Number(date.slice(8, 10))}`;
}

/** "Dec 7, 2026" */
export function fmtDayYear(date: string): string {
  return `${fmtDay(date)}, ${yearOf(date)}`;
}

/** "Dec" */
export function fmtMonth(date: string): string {
  return MONTHS[monthOf(date)];
}

/** "Dec 2026" */
export function fmtMonthYear(date: string): string {
  return `${MONTHS[monthOf(date)]} ${yearOf(date)}`;
}

/** "Dec 7 – 11" or "Nov 30 – Dec 4": the working week starting on this Monday. */
export function fmtWeekSpan(week: WeekKey): string {
  const fri = addDays(week, 4);
  return monthOf(fri) === monthOf(week)
    ? `${fmtDay(week)} – ${Number(fri.slice(8, 10))}`
    : `${fmtDay(week)} – ${fmtDay(fri)}`;
}

/** Today's date in the machine's local timezone. Server-side / event handlers only. */
export function localToday(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
