import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The database module reads its location once, at import time, so point it at a scratch file first.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "staffplan-test-"));
process.env.STAFFPLAN_DB = path.join(dir, "test.db");

let db: typeof import("./db");
let sample: typeof import("./sample");

beforeAll(async () => {
  db = await import("./db");
  sample = await import("./sample");
});

afterAll(() => {
  globalThis.__staffplan?.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("database", () => {
  it("starts empty", () => {
    expect(db.isEmpty()).toBe(true);
    expect(db.getSnapshot().people).toEqual([]);
  });

  it("stores hours, staffs people automatically, and drops rows that become empty", () => {
    const person = db.insertPerson({ name: "Ada", role: "FDE", capacity: 40 });
    const project = db.insertProject({
      name: "Pilot",
      client: "Acme",
      kind: "customer",
      status: "active",
      color: "blue",
      startDate: null,
      endDate: null,
      budgetHours: 100,
      notes: "",
    });
    const cell = { personId: person.id, projectId: project.id, week: "2026-12-07" };

    db.writeCells([{ ...cell, field: "planned", value: 20 }]);
    db.writeCells([{ ...cell, field: "actual", value: 24 }]);
    let snap = db.getSnapshot();
    expect(snap.allocations).toEqual([[person.id, project.id, "2026-12-07", 20, 24]]);
    expect(snap.assignments).toEqual([[person.id, project.id]]);

    db.writeCells([{ ...cell, field: "planned", value: null }]);
    expect(db.getSnapshot().allocations).toEqual([[person.id, project.id, "2026-12-07", null, 24]]);

    db.writeCells([{ ...cell, field: "actual", value: null }]);
    snap = db.getSnapshot();
    expect(snap.allocations).toEqual([]);
    expect(snap.assignments).toHaveLength(1);
  });

  it("keeps history when someone is taken off a project", () => {
    const [person] = db.getSnapshot().people;
    const [project] = db.getSnapshot().projects;
    const base = { personId: person.id, projectId: project.id, field: "planned" as const };
    db.writeCells([
      { ...base, week: "2026-11-23", value: 16 },
      { ...base, week: "2026-12-07", value: 16 },
      { ...base, week: "2026-12-14", value: 16 },
      { personId: person.id, projectId: project.id, week: "2026-12-07", field: "actual", value: 10 },
    ]);

    db.removeAssignment(person.id, project.id, "2026-12-07");

    const snap = db.getSnapshot();
    expect(snap.assignments).toEqual([]);
    expect(snap.allocations.sort((a, b) => a[2].localeCompare(b[2]))).toEqual([
      [person.id, project.id, "2026-11-23", 16, null], // before the cut-off: untouched
      [person.id, project.id, "2026-12-07", null, 10], // plan cleared, logged hours kept
    ]);
  });

  it("rejects hours for people or projects that don't exist", () => {
    expect(() =>
      db.writeCells([{ personId: 999, projectId: 999, week: "2026-12-07", field: "planned", value: 8 }]),
    ).toThrow();
    // ...and the failed batch left nothing behind.
    expect(db.getSnapshot().allocations).toHaveLength(2);
  });

  it("removes a person's hours along with the person", () => {
    const [person] = db.getSnapshot().people;
    db.deletePerson(person.id);
    const snap = db.getSnapshot();
    expect(snap.people).toEqual([]);
    expect(snap.allocations).toEqual([]);
  });

  it("loads the sample data set and clears it again", () => {
    sample.loadSampleData();
    const snap = db.getSnapshot();
    expect(snap.sample).toBe(true);
    expect(snap.people).toHaveLength(7);
    expect(snap.projects.filter((p) => p.kind === "leave")).toHaveLength(1);
    expect(snap.allocations.length).toBeGreaterThan(500);
    // Every allocation is on a Monday and carries at least one value.
    for (const [, , week, planned, actual] of snap.allocations) {
      expect(new Date(`${week}T00:00:00Z`).getUTCDay()).toBe(1);
      expect(planned != null || actual != null).toBe(true);
    }

    db.clearAll();
    expect(db.isEmpty()).toBe(true);
    expect(db.getSnapshot().sample).toBe(false);
  });
});
