"use client";

import { useState } from "react";
import { suggestColor } from "@/lib/stats";
import { useStore } from "@/lib/store";
import {
  KIND_LABEL,
  PROJECT_KINDS,
  PROJECT_STATUSES,
  SERIES_COLORS,
  STATUS_LABEL,
  type ColorKey,
  type Person,
  type Project,
  type ProjectKind,
  type ProjectStatus,
} from "@/lib/types";
import { addWeeks, fmtDayYear, isDateString, mondayOf, weeksInRange } from "@/lib/weeks";
import { Button, Dialog, DialogBody, DialogFooter, Field, colorVar, cx } from "./ui";

const COLOR_NAME: Record<ColorKey, string> = {
  blue: "Blue",
  orange: "Orange",
  aqua: "Aqua",
  yellow: "Yellow",
  magenta: "Magenta",
  green: "Green",
  violet: "Violet",
  red: "Red",
  gray: "Gray",
};

/* ------------------------------------------------------------------ person */

export function PersonDialog({
  person,
  onClose,
  onCreated,
}: {
  person?: Person;
  onClose: () => void;
  onCreated?: (person: Person) => void;
}) {
  const store = useStore();
  const [name, setName] = useState(person?.name ?? "");
  const [role, setRole] = useState(person?.role ?? "");
  const [capacity, setCapacity] = useState(String(person?.capacity ?? 40));
  const [busy, setBusy] = useState(false);

  const hours = Number(capacity);
  const valid = name.trim() !== "" && Number.isFinite(hours) && hours > 0 && hours <= 168;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    const input = { name: name.trim(), role: role.trim(), capacity: hours };
    if (person) {
      store.updatePerson(person.id, input);
    } else {
      setBusy(true);
      const created = await store.addPerson(input);
      if (created) onCreated?.(created);
    }
    onClose();
  }

  return (
    <Dialog title={person ? "Edit person" : "Add a person"} onClose={onClose} width={440}>
      <form onSubmit={submit} className="contents">
        <DialogBody>
          <Field label="Name">
            <input className="control" value={name} onChange={(e) => setName(e.target.value)} data-autofocus="" required />
          </Field>
          <Field label="Role">
            <input
              className="control"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="e.g. Forward deployed engineer"
            />
          </Field>
          <Field
            label="Hours per week"
            hint="Their normal working week. Utilisation and over-allocation warnings are measured against this."
          >
            <input
              className="control tnum"
              type="number"
              min={1}
              max={168}
              step={0.5}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid || busy}>
            {person ? "Save" : "Add person"}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ project */

export function ProjectDialog({
  project,
  onClose,
  onCreated,
}: {
  project?: Project;
  onClose: () => void;
  onCreated?: (project: Project) => void;
}) {
  const store = useStore();
  const [name, setName] = useState(project?.name ?? "");
  const [client, setClient] = useState(project?.client ?? "");
  const [kind, setKind] = useState<ProjectKind>(project?.kind ?? "customer");
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? "active");
  const [color, setColor] = useState<ColorKey>(project?.color ?? suggestColor(store.projects));
  const [startDate, setStartDate] = useState(project?.startDate ?? "");
  const [endDate, setEndDate] = useState(project?.endDate ?? "");
  const [budget, setBudget] = useState(project?.budgetHours != null ? String(project.budgetHours) : "");
  const [notes, setNotes] = useState(project?.notes ?? "");
  const [busy, setBusy] = useState(false);

  const budgetHours = budget.trim() === "" ? null : Number(budget);
  const datesOk = !startDate || !endDate || endDate >= startDate;
  const valid =
    name.trim() !== "" && datesOk && (budgetHours === null || (Number.isFinite(budgetHours) && budgetHours >= 0));

  const clients = [...new Set(store.projects.map((p) => p.client).filter(Boolean))].sort();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    const input = {
      name: name.trim(),
      client: client.trim(),
      kind,
      status,
      color: kind === "leave" ? "gray" : color,
      startDate: startDate || null,
      endDate: endDate || null,
      budgetHours,
      notes: notes.trim(),
    };
    if (project) {
      store.updateProject(project.id, input);
    } else {
      setBusy(true);
      const created = await store.addProject(input);
      if (created) onCreated?.(created);
    }
    onClose();
  }

  return (
    <Dialog title={project ? "Edit project" : "Add a project"} onClose={onClose} width={520}>
      <form onSubmit={submit} className="contents">
        <DialogBody>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Project name">
              <input className="control" value={name} onChange={(e) => setName(e.target.value)} data-autofocus="" required />
            </Field>
            <Field label="Customer">
              <input
                className="control"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                list="known-clients"
                placeholder="Who it's for"
              />
              <datalist id="known-clients">
                {clients.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Type"
              hint={kind === "leave" ? "Hours here reduce a person's available capacity." : undefined}
            >
              <select className="control" value={kind} onChange={(e) => setKind(e.target.value as ProjectKind)}>
                {PROJECT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status" hint={status === "done" ? "Done projects leave the schedule but stay in reports." : undefined}>
              <select className="control" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)}>
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {kind !== "leave" && (
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">Colour</legend>
              <div className="flex gap-2" role="radiogroup" aria-label="Colour">
                {SERIES_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={c === color}
                    aria-label={COLOR_NAME[c]}
                    title={COLOR_NAME[c]}
                    onClick={() => setColor(c)}
                    className={cx(
                      "size-7 rounded-full transition-shadow",
                      c === color && "shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--ink)]",
                    )}
                    style={{ background: colorVar(c) }}
                  />
                ))}
              </div>
            </fieldset>
          )}

          {kind !== "leave" && (
            <div className="grid grid-cols-3 gap-3">
              <Field label="Starts">
                <input className="control" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label="Ends">
                <input className="control" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
              <Field label="Budget (hours)">
                <input
                  className="control tnum"
                  type="number"
                  min={0}
                  step={1}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="Optional"
                />
              </Field>
            </div>
          )}
          {!datesOk && <p className="text-[13px] text-critical-ink">The end date is before the start date.</p>}

          <Field label="Notes">
            <textarea className="control" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid || busy}>
            {project ? "Save" : "Add project"}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ bulk assign */

/** Puts someone on a project for a run of weeks in one go. */
export function AssignDialog({
  onClose,
  personId: initialPerson,
  projectId: initialProject,
}: {
  onClose: () => void;
  personId?: number;
  projectId?: number;
}) {
  const store = useStore();
  const people = store.people.filter((p) => !p.archived);
  const projects = store.projects.filter((p) => !p.archived && p.status !== "done");

  const [personId, setPersonId] = useState<number | "">(initialPerson ?? people[0]?.id ?? "");
  const [projectId, setProjectId] = useState<number | "">(initialProject ?? projects[0]?.id ?? "");
  const [from, setFrom] = useState(store.thisWeek);
  const [to, setTo] = useState(() => {
    const end = initialProject != null ? store.projectsById.get(initialProject)?.endDate : null;
    return end && end >= store.thisWeek ? end : addWeeks(store.thisWeek, 7);
  });
  const [amount, setAmount] = useState("20");
  const [unit, setUnit] = useState<"hours" | "percent">("hours");

  const person = personId === "" ? undefined : store.peopleById.get(personId);
  const project = projectId === "" ? undefined : store.projectsById.get(projectId);
  const n = Number(amount);
  const hours = person && Number.isFinite(n) ? Math.round((unit === "percent" ? (n / 100) * person.capacity : n) * 100) / 100 : NaN;
  const datesOk = isDateString(from) && isDateString(to) && to >= from;
  const weeks = datesOk ? weeksInRange(mondayOf(from), mondayOf(to)) : [];
  const valid = !!person && !!project && weeks.length > 0 && weeks.length <= 156 && hours > 0 && hours <= 168;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || !person || !project) return;
    store.setCells(
      weeks.map((week) => ({ personId: person.id, projectId: project.id, week, field: "planned" as const, value: hours })),
    );
    onClose();
  }

  if (people.length === 0 || projects.length === 0) {
    return (
      <Dialog title="Assign time" onClose={onClose} width={420}>
        <DialogBody>
          <p className="text-ink-2">
            You need at least one person and one active project before you can schedule time.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </Dialog>
    );
  }

  return (
    <Dialog title="Assign time" onClose={onClose} width={480}>
      <form onSubmit={submit} className="contents">
        <DialogBody>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Person">
              <select className="control" value={personId} onChange={(e) => setPersonId(Number(e.target.value))}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Project">
              <select className="control" value={projectId} onChange={(e) => setProjectId(Number(e.target.value))}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.client && p.client !== "Internal" ? `${p.client} · ${p.name}` : p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">
              <input className="control" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
            </Field>
            <Field label="Through">
              <input className="control" type="date" value={to} onChange={(e) => setTo(e.target.value)} required />
            </Field>
          </div>
          <Field label="Each week">
            <div className="flex gap-2">
              <input
                className="control tnum"
                type="number"
                min={0}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
              <select
                className="control w-auto!"
                value={unit}
                onChange={(e) => setUnit(e.target.value as "hours" | "percent")}
                aria-label="Unit"
              >
                <option value="hours">hours</option>
                <option value="percent">% of their week</option>
              </select>
            </div>
          </Field>
          <p className="text-[13px] text-ink-2">
            {valid && person && project
              ? `Plans ${hours}h a week for ${person.name} on ${project.name}, for ${weeks.length} week${weeks.length === 1 ? "" : "s"} (${fmtDayYear(weeks[0])} to ${fmtDayYear(addWeeks(weeks[weeks.length - 1], 0))}). Hours already planned in those weeks are replaced.`
              : !datesOk
                ? "Pick an end date on or after the start date."
                : "Enter how much of each week this takes."}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid}>
            Assign
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
