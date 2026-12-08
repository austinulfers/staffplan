"use client";

/**
 * The whole dataset lives in memory on the client: it is small (a team's schedule), every
 * screen is a different cut of the same rows, and edits should show up everywhere at once.
 * Each change is applied here first and then written to SQLite through a server action.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as api from "@/app/actions";
import { allocKey, pairKey, type AllocMap, type Entry } from "./stats";
import type {
  CellWrite,
  Person,
  PersonInput,
  PersonPatch,
  Project,
  ProjectInput,
  ProjectPatch,
  Snapshot,
} from "./types";
import { mondayOf, type WeekKey } from "./weeks";

interface Data {
  people: Person[];
  projects: Project[];
  /** "personId:projectId" */
  assignments: Set<string>;
  allocs: AllocMap;
  today: string;
  sample: boolean;
}

export interface Store extends Data {
  thisWeek: WeekKey;
  peopleById: Map<number, Person>;
  projectsById: Map<number, Project>;
  entries: Entry[];
  saving: boolean;
  error: string | null;
  dismissError(): void;
  setCells(cells: CellWrite[]): void;
  canUndo: boolean;
  undo(): void;
  addPerson(input: PersonInput): Promise<Person | undefined>;
  updatePerson(id: number, patch: PersonPatch): void;
  removePerson(id: number): void;
  addProject(input: ProjectInput): Promise<Project | undefined>;
  updateProject(id: number, patch: ProjectPatch): void;
  removeProject(id: number): void;
  assign(personId: number, projectId: number): void;
  /** Takes someone off a project from this week on; history is kept. */
  unassign(personId: number, projectId: number): void;
  loadSample(): Promise<void>;
  clearSample(): Promise<void>;
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

function fromSnapshot(s: Snapshot): Data {
  const allocs: AllocMap = new Map();
  for (const [personId, projectId, week, planned, actual] of s.allocations) {
    allocs.set(allocKey(personId, projectId, week), { personId, projectId, week, planned, actual });
  }
  return {
    people: s.people,
    projects: s.projects,
    assignments: new Set(s.assignments.map(([p, j]) => pairKey(p, j))),
    allocs,
    today: s.today,
    sample: s.sample,
  };
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore must be used inside <StoreProvider>");
  return store;
}

const UNDO_LIMIT = 100;

export function StoreProvider({ snapshot, children }: { snapshot: Snapshot; children: React.ReactNode }) {
  const [data, setData] = useState<Data>(() => fromSnapshot(snapshot));
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [undoDepth, setUndoDepth] = useState(0);

  // Mutations read the latest data from a ref so several edits in one tick compose correctly.
  const ref = useRef(data);
  const undoStack = useRef<CellWrite[][]>([]);

  const commit = useCallback((next: Data) => {
    ref.current = next;
    setData(next);
  }, []);

  /** Runs a write. If it fails, says so and reloads from the database so the screen never lies. */
  const persist = useCallback(
    async <T,>(write: () => Promise<T>): Promise<T | undefined> => {
      setPending((n) => n + 1);
      try {
        return await write();
      } catch (err) {
        console.error(err);
        setError("That change couldn't be saved. The view has been reloaded from the database.");
        undoStack.current = [];
        setUndoDepth(0);
        try {
          commit(fromSnapshot(await api.fetchSnapshot()));
        } catch {
          setError("Lost contact with the app server. Check that it is still running, then reload.");
        }
        return undefined;
      } finally {
        setPending((n) => n - 1);
      }
    },
    [commit],
  );

  const applyCells = useCallback(
    (cells: CellWrite[]): CellWrite[] => {
      const cur = ref.current;
      const allocs = new Map(cur.allocs);
      let assignments = cur.assignments;
      const applied: CellWrite[] = [];
      const inverse: CellWrite[] = [];
      for (const c of cells) {
        const key = allocKey(c.personId, c.projectId, c.week);
        const prev = allocs.get(key);
        const before = prev ? prev[c.field] : null;
        if (before === c.value) continue;
        const next: Entry = {
          personId: c.personId,
          projectId: c.projectId,
          week: c.week,
          planned: prev?.planned ?? null,
          actual: prev?.actual ?? null,
          [c.field]: c.value,
        };
        if (next.planned == null && next.actual == null) allocs.delete(key);
        else allocs.set(key, next);
        if (c.value != null && !assignments.has(pairKey(c.personId, c.projectId))) {
          if (assignments === cur.assignments) assignments = new Set(assignments);
          assignments.add(pairKey(c.personId, c.projectId));
        }
        applied.push(c);
        inverse.push({ ...c, value: before });
      }
      if (applied.length === 0) return [];
      commit({ ...cur, allocs, assignments });
      void persist(() => api.saveCells(applied));
      return inverse;
    },
    [commit, persist],
  );

  const setCells = useCallback(
    (cells: CellWrite[]) => {
      const inverse = applyCells(cells);
      if (inverse.length === 0) return;
      undoStack.current.push(inverse);
      if (undoStack.current.length > UNDO_LIMIT) undoStack.current.shift();
      setUndoDepth(undoStack.current.length);
    },
    [applyCells],
  );

  const undo = useCallback(() => {
    const inverse = undoStack.current.pop();
    setUndoDepth(undoStack.current.length);
    if (inverse) applyCells(inverse);
  }, [applyCells]);

  const addPerson = useCallback(
    async (input: PersonInput) => {
      const person = await persist(() => api.createPerson(input));
      if (person) commit({ ...ref.current, people: [...ref.current.people, person].sort(byName) });
      return person;
    },
    [commit, persist],
  );

  const updatePerson = useCallback(
    (id: number, patch: PersonPatch) => {
      const cur = ref.current;
      commit({ ...cur, people: cur.people.map((p) => (p.id === id ? { ...p, ...patch } : p)).sort(byName) });
      void persist(() => api.updatePerson(id, patch));
    },
    [commit, persist],
  );

  const removePerson = useCallback(
    (id: number) => {
      const cur = ref.current;
      commit({
        ...cur,
        people: cur.people.filter((p) => p.id !== id),
        assignments: new Set([...cur.assignments].filter((k) => !k.startsWith(`${id}:`))),
        allocs: new Map([...cur.allocs].filter(([, e]) => e.personId !== id)),
      });
      void persist(() => api.deletePerson(id));
    },
    [commit, persist],
  );

  const addProject = useCallback(
    async (input: ProjectInput) => {
      const project = await persist(() => api.createProject(input));
      if (project) commit({ ...ref.current, projects: [...ref.current.projects, project].sort(byName) });
      return project;
    },
    [commit, persist],
  );

  const updateProject = useCallback(
    (id: number, patch: ProjectPatch) => {
      const cur = ref.current;
      commit({ ...cur, projects: cur.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)).sort(byName) });
      void persist(() => api.updateProject(id, patch));
    },
    [commit, persist],
  );

  const removeProject = useCallback(
    (id: number) => {
      const cur = ref.current;
      commit({
        ...cur,
        projects: cur.projects.filter((p) => p.id !== id),
        assignments: new Set([...cur.assignments].filter((k) => !k.endsWith(`:${id}`))),
        allocs: new Map([...cur.allocs].filter(([, e]) => e.projectId !== id)),
      });
      void persist(() => api.deleteProject(id));
    },
    [commit, persist],
  );

  const assign = useCallback(
    (personId: number, projectId: number) => {
      const cur = ref.current;
      if (cur.assignments.has(pairKey(personId, projectId))) return;
      commit({ ...cur, assignments: new Set(cur.assignments).add(pairKey(personId, projectId)) });
      void persist(() => api.assign(personId, projectId));
    },
    [commit, persist],
  );

  const unassign = useCallback(
    (personId: number, projectId: number) => {
      const cur = ref.current;
      const fromWeek = mondayOf(cur.today);
      const assignments = new Set(cur.assignments);
      assignments.delete(pairKey(personId, projectId));
      const allocs = new Map(cur.allocs);
      for (const [key, e] of cur.allocs) {
        if (e.personId !== personId || e.projectId !== projectId || e.week < fromWeek) continue;
        if (e.actual == null) allocs.delete(key);
        else allocs.set(key, { ...e, planned: null });
      }
      // Undo history may refer to cells this just removed; start it fresh.
      undoStack.current = [];
      setUndoDepth(0);
      commit({ ...cur, assignments, allocs });
      void persist(() => api.unassign(personId, projectId, fromWeek));
    },
    [commit, persist],
  );

  const replaceAll = useCallback(
    async (load: () => Promise<Snapshot>) => {
      const snap = await persist(load);
      if (!snap) return;
      undoStack.current = [];
      setUndoDepth(0);
      commit(fromSnapshot(snap));
    },
    [commit, persist],
  );
  const loadSample = useCallback(() => replaceAll(api.loadSample), [replaceAll]);
  const clearSample = useCallback(() => replaceAll(api.clearSample), [replaceAll]);

  // Warn before closing the tab while a write is still on its way to the database.
  useEffect(() => {
    if (pending === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  const derived = useMemo(
    () => ({
      thisWeek: mondayOf(data.today),
      peopleById: new Map(data.people.map((p) => [p.id, p])),
      projectsById: new Map(data.projects.map((p) => [p.id, p])),
      entries: [...data.allocs.values()],
    }),
    [data],
  );

  const store = useMemo<Store>(
    () => ({
      ...data,
      ...derived,
      saving: pending > 0,
      error,
      dismissError: () => setError(null),
      setCells,
      canUndo: undoDepth > 0,
      undo,
      addPerson,
      updatePerson,
      removePerson,
      addProject,
      updateProject,
      removeProject,
      assign,
      unassign,
      loadSample,
      clearSample,
    }),
    [
      data,
      derived,
      pending,
      error,
      undoDepth,
      setCells,
      undo,
      addPerson,
      updatePerson,
      removePerson,
      addProject,
      updateProject,
      removeProject,
      assign,
      unassign,
      loadSample,
      clearSample,
    ],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
