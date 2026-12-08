import type { WeekKey } from "./weeks";

export const COLOR_KEYS = ["blue", "orange", "aqua", "yellow", "magenta", "green", "violet", "red", "gray"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

/** The eight identity hues, in the fixed order the palette was validated in. Gray is reserved for time off. */
export const SERIES_COLORS: ColorKey[] = ["blue", "orange", "aqua", "yellow", "magenta", "green", "violet", "red"];

export const PROJECT_KINDS = ["customer", "internal", "leave"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const PROJECT_STATUSES = ["pipeline", "active", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const KIND_LABEL: Record<ProjectKind, string> = {
  customer: "Customer",
  internal: "Internal",
  leave: "Time off",
};

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  pipeline: "Pipeline",
  active: "Active",
  done: "Done",
};

export interface Person {
  id: number;
  name: string;
  role: string;
  /** Working hours per week. */
  capacity: number;
  archived: boolean;
}

export interface Project {
  id: number;
  name: string;
  client: string;
  kind: ProjectKind;
  status: ProjectStatus;
  color: ColorKey;
  startDate: string | null;
  endDate: string | null;
  budgetHours: number | null;
  notes: string;
  archived: boolean;
}

export type PersonInput = Pick<Person, "name" | "role" | "capacity">;
export type PersonPatch = Partial<PersonInput & Pick<Person, "archived">>;

export type ProjectInput = Pick<
  Project,
  "name" | "client" | "kind" | "status" | "color" | "startDate" | "endDate" | "budgetHours" | "notes"
>;
export type ProjectPatch = Partial<ProjectInput & Pick<Project, "archived">>;

/** [personId, projectId, week, planned, actual] — compact so the whole history ships in one payload. */
export type AllocTuple = [number, number, WeekKey, number | null, number | null];

export type AllocField = "planned" | "actual";

export interface CellWrite {
  personId: number;
  projectId: number;
  week: WeekKey;
  field: AllocField;
  /** null clears the value. */
  value: number | null;
}

export interface Snapshot {
  people: Person[];
  projects: Project[];
  /** [personId, projectId] pairs: who is staffed on what, independent of hours. */
  assignments: [number, number][];
  allocations: AllocTuple[];
  /** Local date on the machine running the app. */
  today: string;
  /** True while the database still holds the built-in sample data. */
  sample: boolean;
}
