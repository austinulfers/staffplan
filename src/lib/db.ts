/**
 * SQLite persistence (Node's built-in driver, so there is nothing native to install).
 * The database is a single file: ./data/staffplan.db, or wherever STAFFPLAN_DB points.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AllocTuple,
  CellWrite,
  Person,
  PersonInput,
  PersonPatch,
  Project,
  ProjectInput,
  ProjectPatch,
  Snapshot,
} from "./types";
import { localToday, type WeekKey } from "./weeks";

const DB_PATH = process.env.STAFFPLAN_DB ?? path.join(process.cwd(), "data", "staffplan.db");

/** Append-only. Each entry runs once, in order; never edit one that has shipped. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE people (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL,
    role       TEXT    NOT NULL DEFAULT '',
    capacity   REAL    NOT NULL DEFAULT 40,
    archived   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE projects (
    id           INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL,
    client       TEXT    NOT NULL DEFAULT '',
    kind         TEXT    NOT NULL DEFAULT 'customer' CHECK (kind IN ('customer', 'internal', 'leave')),
    status       TEXT    NOT NULL DEFAULT 'active'   CHECK (status IN ('pipeline', 'active', 'done')),
    color        TEXT    NOT NULL DEFAULT 'blue',
    start_date   TEXT,
    end_date     TEXT,
    budget_hours REAL,
    notes        TEXT    NOT NULL DEFAULT '',
    archived     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Who is staffed on what. Keeps a row on the schedule even in weeks with no hours.
  CREATE TABLE assignments (
    person_id  INTEGER NOT NULL REFERENCES people(id)   ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    PRIMARY KEY (person_id, project_id)
  ) WITHOUT ROWID;

  -- Hours per person, project and week. "week" is the ISO date of that week's Monday.
  -- planned = what was scheduled; actual = what really happened, once someone logs it.
  CREATE TABLE allocations (
    person_id  INTEGER NOT NULL REFERENCES people(id)   ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    week       TEXT    NOT NULL,
    planned    REAL,
    actual     REAL,
    PRIMARY KEY (person_id, project_id, week)
  ) WITHOUT ROWID;

  CREATE INDEX allocations_by_project ON allocations (project_id, week);
  CREATE INDEX allocations_by_week    ON allocations (week);

  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID;
  `,
];

type Row = Record<string, unknown>;

declare global {
  var __staffplan: { db: DatabaseSync; path: string; depth: number } | undefined;
}

function migrate(d: DatabaseSync) {
  const current = Number((d.prepare("PRAGMA user_version").get() as Row).user_version);
  for (let v = current; v < MIGRATIONS.length; v++) {
    d.exec("BEGIN IMMEDIATE");
    try {
      d.exec(MIGRATIONS[v]);
      d.exec(`PRAGMA user_version = ${v + 1}`);
      d.exec("COMMIT");
    } catch (err) {
      d.exec("ROLLBACK");
      throw err;
    }
  }
}

export function db(): DatabaseSync {
  const cached = globalThis.__staffplan;
  if (cached && cached.path === DB_PATH) {
    // Dev reloads keep the connection; still pick up migrations added since it was opened.
    migrate(cached.db);
    return cached.db;
  }
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const d = new DatabaseSync(DB_PATH);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  migrate(d);
  globalThis.__staffplan = { db: d, path: DB_PATH, depth: 0 };
  return d;
}

/** Runs fn atomically. Nested calls join the outer transaction. */
export function transaction<T>(fn: () => T): T {
  const d = db();
  const state = globalThis.__staffplan!;
  if (state.depth > 0) return fn();
  d.exec("BEGIN IMMEDIATE");
  state.depth = 1;
  try {
    const result = fn();
    d.exec("COMMIT");
    return result;
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  } finally {
    state.depth = 0;
  }
}

/* ------------------------------------------------------------------ rows */

const PERSON_COLS = "id, name, role, capacity, archived";
const PROJECT_COLS =
  "id, name, client, kind, status, color, start_date, end_date, budget_hours, notes, archived";

function toPerson(r: Row): Person {
  return {
    id: Number(r.id),
    name: String(r.name),
    role: String(r.role),
    capacity: Number(r.capacity),
    archived: Boolean(r.archived),
  };
}

function toProject(r: Row): Project {
  return {
    id: Number(r.id),
    name: String(r.name),
    client: String(r.client),
    kind: r.kind as Project["kind"],
    status: r.status as Project["status"],
    color: r.color as Project["color"],
    startDate: (r.start_date as string | null) ?? null,
    endDate: (r.end_date as string | null) ?? null,
    budgetHours: r.budget_hours == null ? null : Number(r.budget_hours),
    notes: String(r.notes),
    archived: Boolean(r.archived),
  };
}

/* ------------------------------------------------------------------ reads */

export function getSnapshot(): Snapshot {
  const d = db();
  const people = (d.prepare(`SELECT ${PERSON_COLS} FROM people ORDER BY name COLLATE NOCASE`).all() as Row[]).map(
    toPerson,
  );
  const projects = (
    d.prepare(`SELECT ${PROJECT_COLS} FROM projects ORDER BY name COLLATE NOCASE`).all() as Row[]
  ).map(toProject);
  const assignments = (d.prepare("SELECT person_id, project_id FROM assignments").all() as Row[]).map(
    (r): [number, number] => [Number(r.person_id), Number(r.project_id)],
  );
  const allocations = (
    d.prepare("SELECT person_id, project_id, week, planned, actual FROM allocations").all() as Row[]
  ).map(
    (r): AllocTuple => [
      Number(r.person_id),
      Number(r.project_id),
      String(r.week),
      r.planned == null ? null : Number(r.planned),
      r.actual == null ? null : Number(r.actual),
    ],
  );
  return { people, projects, assignments, allocations, today: localToday(), sample: getMeta("sample") === "1" };
}

export function getMeta(key: string): string | null {
  const row = db().prepare("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined;
  return row ? String(row.value) : null;
}

export function setMeta(key: string, value: string | null) {
  if (value == null) db().prepare("DELETE FROM meta WHERE key = ?").run(key);
  else
    db()
      .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, value);
}

/* ------------------------------------------------------------------ people */

export function insertPerson(input: PersonInput): Person {
  const r = db()
    .prepare("INSERT INTO people (name, role, capacity) VALUES (?, ?, ?)")
    .run(input.name, input.role, input.capacity);
  return getPerson(Number(r.lastInsertRowid));
}

export function getPerson(id: number): Person {
  const row = db().prepare(`SELECT ${PERSON_COLS} FROM people WHERE id = ?`).get(id) as Row | undefined;
  if (!row) throw new Error(`Person ${id} not found`);
  return toPerson(row);
}

export function updatePerson(id: number, patch: PersonPatch): Person {
  const next = { ...getPerson(id), ...patch };
  db()
    .prepare("UPDATE people SET name = ?, role = ?, capacity = ?, archived = ? WHERE id = ?")
    .run(next.name, next.role, next.capacity, next.archived ? 1 : 0, id);
  return getPerson(id);
}

export function deletePerson(id: number) {
  db().prepare("DELETE FROM people WHERE id = ?").run(id);
}

/* ------------------------------------------------------------------ projects */

export function insertProject(input: ProjectInput): Project {
  const r = db()
    .prepare(
      `INSERT INTO projects (name, client, kind, status, color, start_date, end_date, budget_hours, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.name,
      input.client,
      input.kind,
      input.status,
      input.color,
      input.startDate,
      input.endDate,
      input.budgetHours,
      input.notes,
    );
  return getProject(Number(r.lastInsertRowid));
}

export function getProject(id: number): Project {
  const row = db().prepare(`SELECT ${PROJECT_COLS} FROM projects WHERE id = ?`).get(id) as Row | undefined;
  if (!row) throw new Error(`Project ${id} not found`);
  return toProject(row);
}

export function updateProject(id: number, patch: ProjectPatch): Project {
  const next = { ...getProject(id), ...patch };
  db()
    .prepare(
      `UPDATE projects SET name = ?, client = ?, kind = ?, status = ?, color = ?, start_date = ?, end_date = ?,
         budget_hours = ?, notes = ?, archived = ? WHERE id = ?`,
    )
    .run(
      next.name,
      next.client,
      next.kind,
      next.status,
      next.color,
      next.startDate,
      next.endDate,
      next.budgetHours,
      next.notes,
      next.archived ? 1 : 0,
      id,
    );
  return getProject(id);
}

export function deleteProject(id: number) {
  db().prepare("DELETE FROM projects WHERE id = ?").run(id);
}

/* ------------------------------------------------------------------ staffing */

export function addAssignment(personId: number, projectId: number) {
  db().prepare("INSERT OR IGNORE INTO assignments (person_id, project_id) VALUES (?, ?)").run(personId, projectId);
}

/**
 * Take someone off a project from `fromWeek` onward: the assignment and any hours planned from
 * that week on are removed. Earlier weeks, and anything already logged as actual, are history and stay.
 */
export function removeAssignment(personId: number, projectId: number, fromWeek: WeekKey) {
  transaction(() => {
    const d = db();
    d.prepare("DELETE FROM assignments WHERE person_id = ? AND project_id = ?").run(personId, projectId);
    d.prepare("UPDATE allocations SET planned = NULL WHERE person_id = ? AND project_id = ? AND week >= ?").run(
      personId,
      projectId,
      fromWeek,
    );
    d.prepare(
      "DELETE FROM allocations WHERE person_id = ? AND project_id = ? AND planned IS NULL AND actual IS NULL",
    ).run(personId, projectId);
  });
}

export function writeCells(cells: CellWrite[]) {
  if (cells.length === 0) return;
  transaction(() => {
    const d = db();
    const setPlanned = d.prepare(
      `INSERT INTO allocations (person_id, project_id, week, planned) VALUES (?, ?, ?, ?)
       ON CONFLICT(person_id, project_id, week) DO UPDATE SET planned = excluded.planned`,
    );
    const setActual = d.prepare(
      `INSERT INTO allocations (person_id, project_id, week, actual) VALUES (?, ?, ?, ?)
       ON CONFLICT(person_id, project_id, week) DO UPDATE SET actual = excluded.actual`,
    );
    const assign = d.prepare("INSERT OR IGNORE INTO assignments (person_id, project_id) VALUES (?, ?)");
    for (const c of cells) {
      (c.field === "planned" ? setPlanned : setActual).run(c.personId, c.projectId, c.week, c.value);
      if (c.value != null) assign.run(c.personId, c.projectId);
    }
    d.exec("DELETE FROM allocations WHERE planned IS NULL AND actual IS NULL");
  });
}

export function clearAll() {
  transaction(() => {
    const d = db();
    d.exec("DELETE FROM allocations; DELETE FROM assignments; DELETE FROM projects; DELETE FROM people;");
    d.exec("DELETE FROM meta WHERE key = 'sample'");
  });
}

export function isEmpty(): boolean {
  const d = db();
  const people = Number((d.prepare("SELECT COUNT(*) AS n FROM people").get() as Row).n);
  const projects = Number((d.prepare("SELECT COUNT(*) AS n FROM projects").get() as Row).n);
  return people === 0 && projects === 0;
}
