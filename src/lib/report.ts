/**
 * Aggregations behind the retrospective views. Pure functions over allocation entries.
 *
 * Vocabulary used throughout:
 *   hours    what counts when looking back: logged hours, or the plan where nothing was logged
 *   to date  weeks that are fully behind us (before the current week)
 *   ahead    the current week onward, i.e. still only a plan
 */
import { hoursOf, type Bucket, type Entry } from "./stats";
import type { Person, Project } from "./types";
import { addWeeks, fmtDay, fmtMonth, fmtMonthYear, fmtWeekSpan, monthOf, weeksBetween, yearOf, type WeekKey } from "./weeks";

export interface Tally {
  toDate: number;
  ahead: number;
  first: WeekKey | null;
  last: WeekKey | null;
}

export const emptyTally = (): Tally => ({ toDate: 0, ahead: 0, first: null, last: null });

export function addToTally(t: Tally, e: Entry, thisWeek: WeekKey) {
  const h = hoursOf(e);
  if (h <= 0) return;
  if (e.week < thisWeek) t.toDate += h;
  else t.ahead += h;
  if (t.first == null || e.week < t.first) t.first = e.week;
  if (t.last == null || e.week > t.last) t.last = e.week;
}

export function tallyBy<K>(entries: Iterable<Entry>, key: (e: Entry) => K, thisWeek: WeekKey): Map<K, Tally> {
  const out = new Map<K, Tally>();
  for (const e of entries) {
    const k = key(e);
    let t = out.get(k);
    if (!t) out.set(k, (t = emptyTally()));
    addToTally(t, e, thisWeek);
  }
  return out;
}

export interface PlanAccuracy {
  /** Planned hours in the weeks where real hours were logged. */
  planned: number;
  /** Hours logged in those same weeks. */
  logged: number;
  /** Share of scheduled person-weeks that have logged hours at all. */
  coverage: number;
}

/** How logged hours compare with the plan. Only weeks where someone logged actuals can say anything. */
export function planAccuracy(entries: Iterable<Entry>): PlanAccuracy {
  let planned = 0;
  let logged = 0;
  let withActual = 0;
  let total = 0;
  for (const e of entries) {
    total++;
    if (e.actual == null) continue;
    withActual++;
    planned += e.planned ?? 0;
    logged += e.actual;
  }
  return { planned, logged, coverage: total > 0 ? withActual / total : 0 };
}

/* ------------------------------------------------------------------ chart buckets */

const WEEKLY_LIMIT = 32;

/** One bar per week, or per month once there are too many weeks to read. */
export function bucketize(from: WeekKey, to: WeekKey): Bucket[] {
  const count = weeksBetween(from, to) + 1;
  if (count <= 0) return [];
  const weeks = Array.from({ length: count }, (_, i) => addWeeks(from, i));
  if (count <= WEEKLY_LIMIT) {
    return weeks.map((w) => ({ key: w, label: fmtDay(w), title: `Week of ${fmtWeekSpan(w)}, ${yearOf(w)}`, weeks: [w] }));
  }
  const buckets: Bucket[] = [];
  for (const w of weeks) {
    const key = w.slice(0, 7);
    const last = buckets[buckets.length - 1];
    if (last && last.key === key) last.weeks.push(w);
    else
      buckets.push({
        key,
        label: monthOf(w) === 0 || buckets.length === 0 ? `${fmtMonth(w)} ’${String(yearOf(w)).slice(2)}` : fmtMonth(w),
        title: fmtMonthYear(w),
        weeks: [w],
      });
  }
  return buckets;
}

/* ------------------------------------------------------------------ ranges */

export type RangePreset = "4w" | "13w" | "26w" | "ytd" | "all" | "next13w" | "custom";

export const RANGE_LABEL: Record<RangePreset, string> = {
  "4w": "Last 4 weeks",
  "13w": "Last 13 weeks",
  "26w": "Last 26 weeks",
  ytd: "This year so far",
  all: "All time to date",
  next13w: "Next 13 weeks (scheduled)",
  custom: "Custom",
};

/**
 * The backward-looking presets end with the last finished week: they describe what happened,
 * not what is planned. "next13w" is the one preset that looks at the plan instead.
 */
export function resolveRange(
  preset: Exclude<RangePreset, "custom">,
  thisWeek: WeekKey,
  earliest: WeekKey | null,
): { from: WeekKey; to: WeekKey } {
  const to = addWeeks(thisWeek, -1);
  switch (preset) {
    case "next13w":
      return { from: thisWeek, to: addWeeks(thisWeek, 12) };
    case "4w":
      return { from: addWeeks(thisWeek, -4), to };
    case "13w":
      return { from: addWeeks(thisWeek, -13), to };
    case "26w":
      return { from: addWeeks(thisWeek, -26), to };
    case "ytd": {
      // First Monday that falls in this calendar year.
      let from = to;
      while (yearOf(addWeeks(from, -1)) === yearOf(to)) from = addWeeks(from, -1);
      return { from, to };
    }
    case "all":
      return { from: earliest && earliest < to ? earliest : to, to };
  }
}

/* ------------------------------------------------------------------ misc */

export function projectLabel(p: Project): string {
  return p.client && p.client !== "Internal" ? `${p.name} · ${p.client}` : p.name;
}

export function csvEscape(value: string | number | null): string {
  if (value == null) return "";
  let s = String(value);
  // Stop spreadsheet apps from running a cell that starts like a formula.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(
  entries: Entry[],
  peopleById: Map<number, Person>,
  projectsById: Map<number, Project>,
): string {
  const header = ["week", "person", "role", "project", "customer", "type", "planned_hours", "logged_hours", "hours"];
  const rows = [...entries]
    .sort((a, b) => a.week.localeCompare(b.week) || a.personId - b.personId || a.projectId - b.projectId)
    .map((e) => {
      const person = peopleById.get(e.personId);
      const project = projectsById.get(e.projectId);
      return [
        e.week,
        person?.name ?? "",
        person?.role ?? "",
        project?.name ?? "",
        project?.client ?? "",
        project?.kind ?? "",
        e.planned,
        e.actual,
        hoursOf(e),
      ]
        .map(csvEscape)
        .join(",");
    });
  return [header.join(","), ...rows].join("\n") + "\n";
}
