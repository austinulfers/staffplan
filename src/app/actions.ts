"use server";

/**
 * Every write the UI can make. These are plain HTTP endpoints under the hood, so each one
 * validates its input instead of trusting the caller.
 */
import * as store from "@/lib/db";
import { loadSampleData } from "@/lib/sample";
import {
  COLOR_KEYS,
  PROJECT_KINDS,
  PROJECT_STATUSES,
  type CellWrite,
  type Person,
  type PersonInput,
  type PersonPatch,
  type Project,
  type ProjectInput,
  type ProjectPatch,
  type Snapshot,
} from "@/lib/types";
import { isDateString, isWeekKey } from "@/lib/weeks";

const MAX_WEEKLY_HOURS = 168;

function fail(message: string): never {
  throw new Error(message);
}

function id(value: unknown, what: string): number {
  if (!Number.isInteger(value) || (value as number) <= 0) fail(`Invalid ${what} id`);
  return value as number;
}

function text(value: unknown, what: string, max: number, required = false): string {
  if (typeof value !== "string") fail(`${what} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) fail(`${what} is required`);
  if (trimmed.length > max) fail(`${what} is too long`);
  return trimmed;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], what: string): T {
  if (!options.includes(value as T)) fail(`Invalid ${what}`);
  return value as T;
}

function optionalDate(value: unknown, what: string): string | null {
  if (value == null || value === "") return null;
  if (!isDateString(value)) fail(`${what} must be a date`);
  return value;
}

function hours(value: unknown, what: string, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
    fail(`${what} must be between 0 and ${max}`);
  }
  return Math.round(value * 100) / 100;
}

function cleanPerson(input: Partial<PersonInput>, partial: boolean): Partial<PersonInput> {
  const out: Partial<PersonInput> = {};
  if (!partial || input.name !== undefined) out.name = text(input.name, "Name", 120, true);
  if (!partial || input.role !== undefined) out.role = text(input.role ?? "", "Role", 120);
  if (!partial || input.capacity !== undefined) {
    out.capacity = hours(input.capacity, "Weekly capacity", MAX_WEEKLY_HOURS);
    if (out.capacity === 0) fail("Weekly capacity must be more than 0");
  }
  return out;
}

function cleanProject(input: Partial<ProjectInput>, partial: boolean): Partial<ProjectInput> {
  const out: Partial<ProjectInput> = {};
  if (!partial || input.name !== undefined) out.name = text(input.name, "Name", 120, true);
  if (!partial || input.client !== undefined) out.client = text(input.client ?? "", "Client", 120);
  if (!partial || input.kind !== undefined) out.kind = oneOf(input.kind, PROJECT_KINDS, "project type");
  if (!partial || input.status !== undefined) out.status = oneOf(input.status, PROJECT_STATUSES, "status");
  if (!partial || input.color !== undefined) out.color = oneOf(input.color, COLOR_KEYS, "colour");
  if (!partial || input.startDate !== undefined) out.startDate = optionalDate(input.startDate, "Start date");
  if (!partial || input.endDate !== undefined) out.endDate = optionalDate(input.endDate, "End date");
  if (!partial || input.budgetHours !== undefined) {
    out.budgetHours = input.budgetHours == null ? null : hours(input.budgetHours, "Budget", 1_000_000);
  }
  if (!partial || input.notes !== undefined) out.notes = text(input.notes ?? "", "Notes", 5000);
  if (out.startDate && out.endDate && out.endDate < out.startDate) fail("End date is before the start date");
  return out;
}

/* ------------------------------------------------------------------ people */

export async function createPerson(input: PersonInput): Promise<Person> {
  return store.insertPerson(cleanPerson(input, false) as PersonInput);
}

export async function updatePerson(personId: number, patch: PersonPatch): Promise<Person> {
  const clean: PersonPatch = cleanPerson(patch, true);
  if (patch.archived !== undefined) clean.archived = Boolean(patch.archived);
  return store.updatePerson(id(personId, "person"), clean);
}

export async function deletePerson(personId: number): Promise<void> {
  store.deletePerson(id(personId, "person"));
}

/* ------------------------------------------------------------------ projects */

export async function createProject(input: ProjectInput): Promise<Project> {
  return store.insertProject(cleanProject(input, false) as ProjectInput);
}

export async function updateProject(projectId: number, patch: ProjectPatch): Promise<Project> {
  const clean: ProjectPatch = cleanProject(patch, true);
  if (patch.archived !== undefined) clean.archived = Boolean(patch.archived);
  return store.updateProject(id(projectId, "project"), clean);
}

export async function deleteProject(projectId: number): Promise<void> {
  store.deleteProject(id(projectId, "project"));
}

/* ------------------------------------------------------------------ staffing */

export async function assign(personId: number, projectId: number): Promise<void> {
  store.addAssignment(id(personId, "person"), id(projectId, "project"));
}

export async function unassign(personId: number, projectId: number, fromWeek: string): Promise<void> {
  if (!isWeekKey(fromWeek)) fail("Invalid week");
  store.removeAssignment(id(personId, "person"), id(projectId, "project"), fromWeek);
}

export async function saveCells(cells: CellWrite[]): Promise<void> {
  if (!Array.isArray(cells) || cells.length > 5000) fail("Invalid batch");
  const clean = cells.map((c): CellWrite => {
    if (!isWeekKey(c.week)) fail("Invalid week");
    return {
      personId: id(c.personId, "person"),
      projectId: id(c.projectId, "project"),
      week: c.week,
      field: oneOf(c.field, ["planned", "actual"] as const, "field"),
      value: c.value == null ? null : hours(c.value, "Hours", MAX_WEEKLY_HOURS),
    };
  });
  store.writeCells(clean);
}

/* ------------------------------------------------------------------ whole dataset */

export async function fetchSnapshot(): Promise<Snapshot> {
  return store.getSnapshot();
}

/** Only allowed on an empty database, so it can never overwrite real data. */
export async function loadSample(): Promise<Snapshot> {
  if (!store.isEmpty()) fail("Sample data can only be loaded into an empty workspace");
  loadSampleData();
  return store.getSnapshot();
}

/** Removes the sample data. Refuses once the sample flag is gone, i.e. on real data. */
export async function clearSample(): Promise<Snapshot> {
  if (store.getMeta("sample") !== "1") fail("This workspace does not contain sample data");
  store.clearAll();
  return store.getSnapshot();
}
