/**
 * Turns the raw dataset into the rows the schedule grid draws, for one window of weeks.
 */
import type { MixSegment } from "@/components/ui";
import { groupBy as groupItems, pairKey, type Entry } from "@/lib/stats";
import type { AllocField, Person, Project, ProjectKind } from "@/lib/types";
import { monthOf, type WeekKey } from "@/lib/weeks";

export type GroupBy = "person" | "project";
export type Unit = "hours" | "percent";

export interface WeekMeta {
  week: WeekKey;
  past: boolean;
  now: boolean;
  monthStart: boolean;
}

export interface CellModel {
  /** Hours shown in the cell, or null when empty. */
  hours: number | null;
  planned: number | null;
  /** Actuals view only: nothing was logged, so the plan is shown as a stand-in. */
  fallback: boolean;
  /** Actuals view only: logged hours differ from what was planned. */
  differs: boolean;
  /** Actuals view only: the week hasn't happened yet, so there is nothing to log. */
  locked: boolean;
}

export interface PairRow {
  key: string;
  person: Person;
  project: Project;
  /** False when the row is only here because of history in the visible weeks. */
  assigned: boolean;
  cells: CellModel[];
  /** Hours planned from the current week onward, across all time. */
  plannedAhead: number;
}

export interface PersonWeek {
  work: number;
  leave: number;
  capacity: number;
  segments: MixSegment[];
}

export interface Group {
  id: number;
  person?: Person;
  project?: Project;
  rows: PairRow[];
  /** Per visible week. Person groups carry the capacity picture; project groups just the total. */
  personWeeks?: PersonWeek[];
  totals: number[];
}

export interface TeamWeek {
  work: number;
  available: number;
}

export interface ScheduleModel {
  groups: Group[];
  rowByKey: Map<string, PairRow>;
  team: TeamWeek[];
}

export interface ModelInput {
  entries: Entry[];
  assignments: Set<string>;
  people: Person[];
  projects: Project[];
  peopleById: Map<number, Person>;
  projectsById: Map<number, Project>;
  thisWeek: WeekKey;
}

const KIND_ORDER: Record<ProjectKind, number> = { customer: 0, internal: 1, leave: 2 };

const byProject = (a: Project, b: Project) =>
  KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
  a.client.localeCompare(b.client, undefined, { sensitivity: "base" }) ||
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function weekMeta(weeks: WeekKey[], thisWeek: WeekKey): WeekMeta[] {
  return weeks.map((week, i) => ({
    week,
    past: week < thisWeek,
    now: week === thisWeek,
    monthStart: i > 0 && monthOf(week) !== monthOf(weeks[i - 1]),
  }));
}

export function buildModel(
  data: ModelInput,
  weeks: WeekKey[],
  grouping: GroupBy,
  mode: AllocField,
  includePipeline: boolean,
): ScheduleModel {
  const first = weeks[0];
  const last = weeks[weeks.length - 1];
  const indexOf = new Map(weeks.map((w, i) => [w, i]));

  interface Draft {
    person: Person;
    project: Project;
    entries: (Entry | undefined)[];
    assigned: boolean;
    plannedAhead: number;
  }
  const drafts = new Map<string, Draft>();

  const ensure = (personId: number, projectId: number): Draft | undefined => {
    const key = pairKey(personId, projectId);
    const existing = drafts.get(key);
    if (existing) return existing;
    const person = data.peopleById.get(personId);
    const project = data.projectsById.get(projectId);
    if (!person || !project) return undefined;
    if (!includePipeline && project.status === "pipeline") return undefined;
    const draft: Draft = { person, project, entries: new Array(weeks.length), assigned: false, plannedAhead: 0 };
    drafts.set(key, draft);
    return draft;
  };

  // Anything with hours in the visible weeks gets a row, whatever its status: history is never hidden.
  for (const e of data.entries) {
    if (e.week < first || e.week > last) continue;
    const draft = ensure(e.personId, e.projectId);
    if (draft) draft.entries[indexOf.get(e.week)!] = e;
  }

  // Current staffing gets a row even where the visible weeks are still empty.
  for (const key of data.assignments) {
    const [personId, projectId] = key.split(":").map(Number);
    const existing = drafts.get(key);
    if (existing) {
      existing.assigned = true;
      continue;
    }
    const person = data.peopleById.get(personId);
    const project = data.projectsById.get(projectId);
    if (!person || !project || person.archived || project.archived || project.status === "done") continue;
    const draft = ensure(personId, projectId);
    if (draft) draft.assigned = true;
  }

  for (const e of data.entries) {
    if (e.week < data.thisWeek || !e.planned) continue;
    const draft = drafts.get(pairKey(e.personId, e.projectId));
    if (draft) draft.plannedAhead += e.planned;
  }

  const toCell = (e: Entry | undefined, week: WeekKey): CellModel => {
    const planned = e?.planned ?? null;
    const actual = e?.actual ?? null;
    if (mode === "planned") return { hours: planned, planned, fallback: false, differs: false, locked: false };
    if (week > data.thisWeek) return { hours: planned, planned, fallback: true, differs: false, locked: true };
    return {
      hours: actual ?? planned,
      planned,
      fallback: actual == null && planned != null,
      differs: actual != null && actual !== (planned ?? 0),
      locked: false,
    };
  };

  const rowByKey = new Map<string, PairRow>();
  for (const [key, d] of drafts) {
    rowByKey.set(key, {
      key,
      person: d.person,
      project: d.project,
      assigned: d.assigned,
      plannedAhead: d.plannedAhead,
      cells: weeks.map((week, i) => toCell(d.entries[i], week)),
    });
  }

  const rows = [...rowByKey.values()];
  const rowsByPerson = groupItems(rows, (r) => r.person.id);

  const personWeeksOf = (person: Person, personRows: PairRow[]): PersonWeek[] =>
    weeks.map((_, i) => {
      let work = 0;
      let leave = 0;
      const segments: MixSegment[] = [];
      for (const r of personRows) {
        const h = r.cells[i].hours ?? 0;
        if (h <= 0) continue;
        if (r.project.kind === "leave") leave += h;
        else work += h;
        segments.push({ key: r.project.id, color: r.project.color, value: h, label: r.project.name });
      }
      return { work, leave, capacity: person.capacity, segments };
    });

  // Team load is the same whichever way the grid is grouped.
  const team: TeamWeek[] = weeks.map(() => ({ work: 0, available: 0 }));
  const personGroups: Group[] = [];
  for (const person of data.people) {
    const personRows = (rowsByPerson.get(person.id) ?? []).sort((a, b) => byProject(a.project, b.project));
    if (person.archived && personRows.length === 0) continue;
    const personWeeks = personWeeksOf(person, personRows);
    personWeeks.forEach((w, i) => {
      team[i].work += w.work;
      if (!person.archived || w.work > 0) team[i].available += Math.max(0, w.capacity - w.leave);
    });
    personGroups.push({ id: person.id, person, rows: personRows, personWeeks, totals: personWeeks.map((w) => w.work) });
  }

  if (grouping === "person") return { groups: personGroups, rowByKey, team };

  const rowsByProject = groupItems(rows, (r) => r.project.id);
  const projectGroups: Group[] = [];
  for (const project of [...data.projects].sort(byProject)) {
    const projectRows = (rowsByProject.get(project.id) ?? []).sort((a, b) =>
      a.person.name.localeCompare(b.person.name, undefined, { sensitivity: "base" }),
    );
    const hidden =
      project.archived || project.status === "done" || (!includePipeline && project.status === "pipeline");
    if (hidden && projectRows.length === 0) continue;
    projectGroups.push({
      id: project.id,
      project,
      rows: projectRows,
      totals: weeks.map((_, i) => projectRows.reduce((s, r) => s + (r.cells[i].hours ?? 0), 0)),
    });
  }
  return { groups: projectGroups, rowByKey, team };
}
