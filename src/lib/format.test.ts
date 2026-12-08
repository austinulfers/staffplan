import { describe, expect, it } from "vitest";
import { fmtHours, fmtSigned, initials, parseHoursInput } from "./format";

describe("parseHoursInput", () => {
  it("reads plain hours", () => {
    expect(parseHoursInput("20", 40, false)).toBe(20);
    expect(parseHoursInput(" 7.5h ", 40, false)).toBe(7.5);
    expect(parseHoursInput("7,5", 40, false)).toBe(7.5);
  });

  it("reads percentages of the person's week", () => {
    expect(parseHoursInput("50%", 40, false)).toBe(20);
    expect(parseHoursInput("50", 32, true)).toBe(16);
    // An explicit unit wins over the grid's current mode.
    expect(parseHoursInput("12h", 40, true)).toBe(12);
  });

  it("treats empty as 'clear' and junk as 'not a number'", () => {
    expect(parseHoursInput("", 40, false)).toBeNull();
    expect(parseHoursInput("abc", 40, false)).toBeUndefined();
    expect(parseHoursInput("-4", 40, false)).toBeUndefined();
    expect(parseHoursInput("500", 40, false)).toBeUndefined();
  });
});

describe("display helpers", () => {
  it("formats hours and signed values", () => {
    expect(fmtHours(32)).toBe("32h");
    expect(fmtHours(7.25)).toBe("7.3h");
    expect(fmtHours(1284.4)).toBe("1,284h");
    expect(fmtSigned(12.34, "%")).toBe("+12.3%");
    expect(fmtSigned(-3, "h")).toBe("−3h");
    expect(fmtSigned(0, "h")).toBe("0h");
  });

  it("makes initials", () => {
    expect(initials("Maya Chen")).toBe("MC");
    expect(initials("Cher")).toBe("CH");
    expect(initials("Ana de la Cruz")).toBe("AC");
  });
});
