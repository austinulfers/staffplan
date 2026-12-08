import { describe, expect, it } from "vitest";
import { addWeeks, fmtWeekSpan, isWeekKey, mondayOf, weekRange, weeksBetween, weeksInRange } from "./weeks";

describe("mondayOf", () => {
  it("maps every day of a week to that week's Monday", () => {
    for (const day of ["2026-12-07", "2026-12-08", "2026-12-11", "2026-12-12", "2026-12-13"]) {
      expect(mondayOf(day)).toBe("2026-12-07");
    }
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
  });

  it("crosses month and year boundaries", () => {
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
    expect(mondayOf("2026-03-01")).toBe("2026-02-23");
  });
});

describe("week arithmetic", () => {
  it("is not thrown off by daylight-saving changes", () => {
    // US clocks change on 2026-03-08 and 2026-11-01.
    expect(addWeeks("2026-03-02", 1)).toBe("2026-03-09");
    expect(addWeeks("2026-10-26", 1)).toBe("2026-11-02");
    expect(weeksBetween("2026-03-02", "2026-11-02")).toBe(35);
  });

  it("moves backwards and across years", () => {
    expect(addWeeks("2026-12-28", 1)).toBe("2027-01-04");
    expect(addWeeks("2027-01-04", -1)).toBe("2026-12-28");
  });

  it("builds ranges", () => {
    expect(weekRange("2026-12-07", 3)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(weeksInRange("2026-12-07", "2026-12-07")).toEqual(["2026-12-07"]);
    expect(weeksInRange("2026-12-14", "2026-12-07")).toEqual([]);
  });
});

describe("isWeekKey", () => {
  it("accepts only real Mondays in ISO form", () => {
    expect(isWeekKey("2026-12-07")).toBe(true);
    expect(isWeekKey("2026-12-08")).toBe(false);
    expect(isWeekKey("2026-02-30")).toBe(false);
    expect(isWeekKey("12/07/2026")).toBe(false);
    expect(isWeekKey(20261207)).toBe(false);
  });
});

describe("fmtWeekSpan", () => {
  it("shows Monday to Friday", () => {
    expect(fmtWeekSpan("2026-12-07")).toBe("Dec 7 – 11");
    expect(fmtWeekSpan("2026-11-30")).toBe("Nov 30 – Dec 4");
  });
});
