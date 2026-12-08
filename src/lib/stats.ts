/**
 * Pure helpers shared by the schedule and the reports. No React, no I/O.
 */
import { SERIES_COLORS, type ColorKey, type Person, type Project } from "./types";
import { addWeeks, weeksBetween, type WeekKey } from "./weeks";

export interface Entry {
  personId: number;
  projectId: number;
  week: WeekKey;
  planned: number | null;
  actual: number | null;
}

export type AllocMap = Map<string, Entry>;

export const allocKey = (personId: number, projectId: number, week: WeekKey) => `${personId}:${projectId}:${week}`;
export const pairKey = (personId: number, projectId: number) => `${personId}:${projectId}`;

/**
 * The hours that count when looking back: what was logged if anyone logged it,
 * otherwise what was planned. For future weeks this is simply the plan.
 */
export const hoursOf = (e: Pick<Entry, "planned" | "actual">) => e.actual ?? e.planned ?? 0;

export function sumBy<T, K>(items: Iterable<T>, key: (t: T) => K, value: (t: T) => number): Map<K, number> {
  const out = new Map<K, number>();
  for (const item of items) {
    const v = value(item);
    if (v !== 0) out.set(key(item), (out.get(key(item)) ?? 0) + v);
  }
  return out;
}

export function groupBy<T, K>(items: Iterable<T>, key: (t: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(item);
    else out.set(k, [item]);
  }
  return out;
}

export const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const v of values) total += v;
  return total;
};

/** A colour for a new project: the identity hue least used by projects still in play. */
export function suggestColor(projects: Project[]): ColorKey {
  const used = sumBy(
    projects.filter((p) => !p.archived && p.status !== "done"),
    (p) => p.color,
    () => 1,
  );
  let best = SERIES_COLORS[0];
  for (const c of SERIES_COLORS) if ((used.get(c) ?? 0) < (used.get(best) ?? 0)) best = c;
  return best;
}

/* ------------------------------------------------------------------ time spans */

export interface Span {
  first: WeekKey;
  last: WeekKey;
}

/** First and last week in which each key has any hours. */
export function spansBy<K>(entries: Iterable<Entry>, key: (e: Entry) => K): Map<K, Span> {
  const out = new Map<K, Span>();
  for (const e of entries) {
    if (hoursOf(e) <= 0 && (e.planned ?? 0) <= 0) continue;
    const k = key(e);
    const span = out.get(k);
    if (!span) out.set(k, { first: e.week, last: e.week });
    else {
      if (e.week < span.first) span.first = e.week;
      if (e.week > span.last) span.last = e.week;
    }
  }
  return out;
}

/**
 * Hours a person had available between two weeks (inclusive), before time off.
 * We don't store hire or leave dates, so a person counts from the first week they were ever
 * scheduled; archived people stop counting after their last scheduled week.
 */
export function capacityInRange(person: Person, span: Span | undefined, from: WeekKey, to: WeekKey): number {
  if (!span) return 0;
  const start = span.first > from ? span.first : from;
  const end = person.archived && span.last < to ? span.last : to;
  const weeks = weeksBetween(start, end) + 1;
  return weeks > 0 ? weeks * person.capacity : 0;
}

/* ------------------------------------------------------------------ chart buckets */

export interface Bucket {
  key: string;
  /** Axis label, e.g. "Dec 7" or "Dec". */
  label: string;
  /** Longer label for tooltips and tables. */
  title: string;
  weeks: WeekKey[];
}

/** Rounds a chart maximum up to a clean number and returns evenly spaced ticks. */
export function niceScale(max: number, targetTicks = 4): { max: number; ticks: number[] } {
  if (max <= 0) return { max: 1, ticks: [0, 1] };
  const rough = max / targetTicks;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top + step / 2; t += step) ticks.push(Math.round(t * 100) / 100);
  return { max: top, ticks };
}

export function everyWeek(from: WeekKey, to: WeekKey): WeekKey[] {
  const n = weeksBetween(from, to) + 1;
  return Array.from({ length: Math.max(0, n) }, (_, i) => addWeeks(from, i));
}
