import { describe, expect, it } from "vitest";
import { bucketize, csvEscape, planAccuracy, resolveRange, tallyBy } from "./report";
import { capacityInRange, hoursOf, niceScale, type Entry } from "./stats";
import type { Person } from "./types";

const entry = (week: string, planned: number | null, actual: number | null, personId = 1, projectId = 1): Entry => ({
  personId,
  projectId,
  week,
  planned,
  actual,
});

describe("hoursOf", () => {
  it("prefers logged hours, including a logged zero, and falls back to the plan", () => {
    expect(hoursOf(entry("2026-12-07", 20, 24))).toBe(24);
    expect(hoursOf(entry("2026-12-07", 20, 0))).toBe(0);
    expect(hoursOf(entry("2026-12-07", 20, null))).toBe(20);
    expect(hoursOf(entry("2026-12-07", null, null))).toBe(0);
  });
});

describe("tallyBy", () => {
  it("splits finished weeks from the current week onward", () => {
    const t = tallyBy(
      [entry("2026-11-23", 20, 22), entry("2026-11-30", 20, null), entry("2026-12-07", 16, null), entry("2026-12-14", 16, null)],
      (e) => e.projectId,
      "2026-12-07",
    ).get(1)!;
    expect(t.toDate).toBe(42);
    expect(t.ahead).toBe(32);
    expect(t.first).toBe("2026-11-23");
    expect(t.last).toBe("2026-12-14");
  });
});

describe("planAccuracy", () => {
  it("compares only the weeks where hours were logged", () => {
    const a = planAccuracy([entry("2026-11-23", 20, 25), entry("2026-11-30", 20, null), entry("2026-12-07", null, 5)]);
    expect(a.planned).toBe(20);
    expect(a.logged).toBe(30);
    expect(a.coverage).toBeCloseTo(2 / 3);
  });
});

describe("resolveRange", () => {
  const thisWeek = "2026-12-07";
  it("ends backward-looking presets on the last finished week", () => {
    expect(resolveRange("4w", thisWeek, null)).toEqual({ from: "2026-11-09", to: "2026-11-30" });
    expect(resolveRange("13w", thisWeek, null)).toEqual({ from: "2026-09-07", to: "2026-11-30" });
  });
  it("starts the year on its first Monday", () => {
    expect(resolveRange("ytd", thisWeek, null)).toEqual({ from: "2026-01-05", to: "2026-11-30" });
  });
  it("uses the earliest data for all-time, and looks ahead for next13w", () => {
    expect(resolveRange("all", thisWeek, "2026-05-11")).toEqual({ from: "2026-05-11", to: "2026-11-30" });
    expect(resolveRange("all", thisWeek, null)).toEqual({ from: "2026-11-30", to: "2026-11-30" });
    expect(resolveRange("next13w", thisWeek, null)).toEqual({ from: "2026-12-07", to: "2027-03-01" });
  });
});

describe("bucketize", () => {
  it("is weekly for short ranges and monthly for long ones", () => {
    const weekly = bucketize("2026-09-07", "2026-11-30");
    expect(weekly).toHaveLength(13);
    expect(weekly[0].weeks).toEqual(["2026-09-07"]);

    const monthly = bucketize("2026-01-05", "2026-11-30");
    expect(monthly).toHaveLength(11);
    expect(monthly[0].title).toBe("Jan 2026");
    expect(monthly.flatMap((b) => b.weeks)).toHaveLength(48);
  });
});

describe("capacityInRange", () => {
  const person: Person = { id: 1, name: "A", role: "", capacity: 40, archived: false };
  it("counts from the first week someone was ever scheduled", () => {
    expect(capacityInRange(person, { first: "2026-11-16", last: "2026-12-14" }, "2026-11-02", "2026-11-30")).toBe(120);
    expect(capacityInRange(person, { first: "2026-01-05", last: "2026-12-14" }, "2026-11-02", "2026-11-30")).toBe(200);
    expect(capacityInRange(person, undefined, "2026-11-02", "2026-11-30")).toBe(0);
  });
  it("stops counting archived people after their last scheduled week", () => {
    const gone = { ...person, archived: true };
    expect(capacityInRange(gone, { first: "2026-01-05", last: "2026-11-09" }, "2026-11-02", "2026-11-30")).toBe(80);
  });
});

describe("niceScale", () => {
  it("rounds the axis up to clean steps", () => {
    expect(niceScale(264)).toEqual({ max: 300, ticks: [0, 100, 200, 300] });
    expect(niceScale(43)).toEqual({ max: 60, ticks: [0, 20, 40, 60] });
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0, 1] });
  });
});

describe("csvEscape", () => {
  it("quotes what needs quoting and defuses spreadsheet formulas", () => {
    expect(csvEscape("plain")).toBe("plain");
    expect(csvEscape('Acme, "North"')).toBe('"Acme, ""North"""');
    expect(csvEscape("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvEscape(-4)).toBe("-4");
    expect(csvEscape(null)).toBe("");
  });
});
