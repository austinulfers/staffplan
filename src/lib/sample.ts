/**
 * Built-in sample data: a seven-person forward deployed team, a handful of customer
 * engagements at different stages, and ~7 months of history around today. It exists so the
 * app can be explored before real data is entered, and is removed with one click.
 */
import { addAssignment, clearAll, insertPerson, insertProject, setMeta, transaction, writeCells } from "./db";
import type { CellWrite, ColorKey, ProjectKind, ProjectStatus } from "./types";
import { addDays, addWeeks, localToday, mondayOf } from "./weeks";

const FIRST_WEEK = -30;
const LAST_WEEK = 12;

/** [name, role, weekly capacity, first week on the team (relative to this week)] */
const PEOPLE: [string, string, number, number][] = [
  ["Maya Chen", "Staff FDE", 40, FIRST_WEEK],
  ["Jordan Alvarez", "Senior FDE", 40, FIRST_WEEK],
  ["Priya Raman", "FDE", 40, FIRST_WEEK],
  ["Sam Okafor", "Solutions Architect", 40, FIRST_WEEK],
  ["Elena Petrova", "FDE", 40, FIRST_WEEK],
  ["Theo Lindqvist", "FDE · 4-day week", 32, FIRST_WEEK],
  ["Noor Haddad", "FDE", 40, -10],
];
const [MAYA, JORDAN, PRIYA, SAM, ELENA, THEO, NOOR] = [0, 1, 2, 3, 4, 5, 6];

interface ProjectSpec {
  name: string;
  client: string;
  kind: ProjectKind;
  status: ProjectStatus;
  color: ColorKey;
  /** Weeks relative to the current week, inclusive. */
  from: number;
  to: number;
  budget: number | null;
  /** How actual hours ran against the plan on average (1.1 = 10% over). */
  drift: number;
  /** [person, share of their week, from?, to?] */
  team: [number, number, number?, number?][];
  notes?: string;
}

const PROJECTS: ProjectSpec[] = [
  {
    name: "Routing copilot",
    client: "Northwind Logistics",
    kind: "customer",
    status: "active",
    color: "blue",
    from: -28,
    to: LAST_WEEK,
    budget: 2000,
    drift: 1.03,
    team: [
      [MAYA, 0.6],
      [PRIYA, 0.5],
      [THEO, 0.4],
    ],
    notes: "Phase 2 (multi-depot routing) kicked off in the autumn. Renewal conversation in Q1.",
  },
  {
    name: "Claims triage pilot",
    client: "Helio Health",
    kind: "customer",
    status: "active",
    color: "orange",
    from: -16,
    to: 6,
    budget: 1200,
    drift: 1.14,
    team: [
      [JORDAN, 0.7],
      [ELENA, 0.4],
      [NOOR, 0.5, -8],
      [THEO, 0.4, -8],
    ],
    notes: "Integration with their claims system took longer than scoped; extra hands added in October.",
  },
  {
    name: "KYC automation",
    client: "Brightline Bank",
    kind: "customer",
    status: "active",
    color: "aqua",
    from: -8,
    to: LAST_WEEK,
    budget: 1400,
    drift: 0.98,
    team: [
      [SAM, 0.5],
      [ELENA, 0.5],
      [MAYA, 0.2],
      [PRIYA, 0.3, 1],
    ],
  },
  {
    name: "Dispatch agent",
    client: "Atlas Freight",
    kind: "customer",
    status: "done",
    color: "yellow",
    from: FIRST_WEEK,
    to: -9,
    budget: 1500,
    drift: 1.1,
    team: [
      [JORDAN, 0.8],
      [SAM, 0.5],
      [THEO, 0.5],
      [PRIYA, 0.3],
      [ELENA, 0.3],
    ],
    notes: "Handed over to the customer's platform team in October.",
  },
  {
    name: "Field ops assistant",
    client: "Cobalt Energy",
    kind: "customer",
    status: "pipeline",
    color: "magenta",
    from: 3,
    to: LAST_WEEK,
    budget: 600,
    drift: 1,
    team: [
      [SAM, 0.4],
      [NOOR, 0.5],
      [JORDAN, 0.3],
    ],
    notes: "Not signed yet. Pencilled in to see what it does to the team's load in January.",
  },
  {
    name: "Support deflection",
    client: "Juniper Retail",
    kind: "customer",
    status: "done",
    color: "green",
    from: FIRST_WEEK,
    to: -18,
    budget: 700,
    drift: 0.95,
    team: [
      [MAYA, 0.4],
      [ELENA, 0.6],
      [PRIYA, 0.4],
    ],
  },
  {
    name: "Platform tooling",
    client: "Internal",
    kind: "internal",
    status: "active",
    color: "violet",
    from: FIRST_WEEK,
    to: LAST_WEEK,
    budget: null,
    drift: 0.9,
    team: [
      [MAYA, 0.1],
      [JORDAN, 0.1],
      [PRIYA, 0.15],
      [SAM, 0.2],
      [ELENA, 0.1],
      [THEO, 0.1],
      [NOOR, 0.2, -8],
    ],
  },
  {
    name: "Pre-sales support",
    client: "Internal",
    kind: "internal",
    status: "active",
    color: "red",
    from: FIRST_WEEK,
    to: LAST_WEEK,
    budget: null,
    drift: 1.05,
    team: [[SAM, 0.3]],
  },
  {
    name: "Hiring & onboarding",
    client: "Internal",
    kind: "internal",
    status: "active",
    color: "green",
    from: FIRST_WEEK,
    to: LAST_WEEK,
    budget: null,
    drift: 1,
    team: [
      [MAYA, 0.1],
      [NOOR, 0.8, -10, -9],
    ],
  },
];

/** Time off, in hours: person -> relative week -> hours. */
const LEAVE: Record<number, Record<number, number>> = {
  [MAYA]: { [-12]: 40, 3: 16 },
  [JORDAN]: { [-5]: 16 },
  [PRIYA]: { [-22]: 40, 2: 40 },
  [SAM]: { [-14]: 40, [-2]: 8 },
  [ELENA]: { [-3]: 8, 7: 24 },
  [THEO]: { [-20]: 32 },
};

/** Small deterministic PRNG so the sample looks the same every time it is loaded. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;

export function loadSampleData() {
  const thisWeek = mondayOf(localToday());
  const rand = mulberry32(20261208);

  transaction(() => {
    clearAll();

    const personIds = PEOPLE.map(([name, role, capacity]) => insertPerson({ name, role, capacity }).id);
    const projectIds = PROJECTS.map((p) => {
      const start = addWeeks(thisWeek, p.from);
      // Open-ended internal work has no end date; everything else ends on the Friday of its last week.
      const end = p.kind === "internal" ? null : addDays(addWeeks(thisWeek, p.to), 4);
      return insertProject({
        name: p.name,
        client: p.client,
        kind: p.kind,
        status: p.status,
        color: p.color,
        startDate: start,
        endDate: end,
        budgetHours: p.budget,
        notes: p.notes ?? "",
      }).id;
    });
    const leaveId = insertProject({
      name: "Time off",
      client: "",
      kind: "leave",
      status: "active",
      color: "gray",
      startDate: null,
      endDate: null,
      budgetHours: null,
      notes: "Holidays, sick days and other leave. Hours here reduce a person's available capacity.",
    }).id;

    const cells: CellWrite[] = [];

    PEOPLE.forEach(([, , capacity, joined], person) => {
      for (let w = Math.max(FIRST_WEEK, joined); w <= LAST_WEEK; w++) {
        const week = addWeeks(thisWeek, w);
        const leave = LEAVE[person]?.[w] ?? 0;
        if (leave > 0) {
          cells.push({ personId: personIds[person], projectId: leaveId, week, field: "planned", value: leave });
        }
        const available = Math.max(0, capacity - leave);
        if (available === 0) continue;

        const active = PROJECTS.flatMap((p, i) => {
          const member = p.team.find(([who]) => who === person);
          if (!member) return [];
          const [, share, from = p.from, to = p.to] = member;
          return w >= Math.max(p.from, from) && w <= Math.min(p.to, to) ? [{ spec: p, id: projectIds[i], share }] : [];
        });
        const totalShare = active.reduce((s, a) => s + a.share, 0);
        // Past weeks were levelled to fit the week. Future weeks are left as pencilled in, so
        // the overload that the pipeline deal would cause in January is visible.
        const scale = w < 0 && totalShare > 1 ? 1 / totalShare : 1;

        for (const { spec, id, share } of active) {
          const planned = Math.max(2, roundTo(available * share * scale, 2));
          cells.push({ personId: personIds[person], projectId: id, week, field: "planned", value: planned });
          // Most finished weeks have had their real hours logged; the rest fall back to the plan.
          if (w < 0 && rand() < 0.8) {
            const actual = Math.max(0, roundTo(planned * spec.drift * (0.85 + rand() * 0.3), 1));
            cells.push({ personId: personIds[person], projectId: id, week, field: "actual", value: actual });
          }
        }
      }
    });

    writeCells(cells);

    PROJECTS.forEach((p, i) => p.team.forEach(([who]) => addAssignment(personIds[who], projectIds[i])));
    setMeta("sample", "1");
  });
}
