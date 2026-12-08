"use client";

import { ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Plus, Undo2, X } from "lucide-react";
import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AssignDialog, PersonDialog, ProjectDialog } from "@/components/forms";
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dot,
  EmptyState,
  IconButton,
  MixBar,
  Popover,
  Segmented,
  cx,
  usePopover,
} from "@/components/ui";
import { fmtHours, fmtNum, fmtPct, parseHoursInput, plural } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { AllocField, CellWrite } from "@/lib/types";
import { addWeeks, fmtDay, fmtDayYear, fmtMonth, fmtWeekSpan, weekRange, yearOf } from "@/lib/weeks";
import {
  buildModel,
  weekMeta,
  type CellModel,
  type Group,
  type GroupBy,
  type PairRow,
  type TeamWeek,
  type Unit,
  type WeekMeta,
} from "./model";

interface Selection {
  row: string;
  anchor: number;
  focus: number;
}

interface Editing {
  row: string;
  idx: number;
  initial: string;
  selectAll: boolean;
}

type Move = "left" | "right" | "up" | "down";

const SPANS = [8, 13, 26] as const;

/** The plan looks ahead from last week; actuals look back, ending with the current week. */
function defaultStart(mode: AllocField, span: number, thisWeek: string): string {
  return addWeeks(thisWeek, mode === "actual" ? -(span - 1) : -1);
}

function cellText(hours: number | null, capacity: number, unit: Unit): string {
  if (hours == null) return "";
  return unit === "percent" ? `${Math.round((hours / capacity) * 100)}%` : fmtNum(hours);
}

function editText(hours: number | null, capacity: number, unit: Unit): string {
  if (hours == null) return "";
  return unit === "percent" ? String(Math.round((hours / capacity) * 100)) : String(hours);
}

export function ScheduleView() {
  const store = useStore();
  const { thisWeek } = store;

  const [grouping, setGrouping] = useState<GroupBy>("person");
  const [mode, setMode] = useState<AllocField>("planned");
  const [unit, setUnit] = useState<Unit>("hours");
  const [span, setSpan] = useState<number>(13);
  const [start, setStart] = useState(() => defaultStart("planned", 13, thisWeek));
  const [includePipeline, setIncludePipeline] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const [sel, setSel] = useState<Selection | null>(null);
  const [edit, setEdit] = useState<Editing | null>(null);
  const [dialog, setDialog] = useState<
    | { type: "assign" }
    | { type: "person"; forProject?: number }
    | { type: "project"; forPerson?: number }
    | { type: "remove"; row: PairRow }
    | null
  >(null);
  const [picker, setPicker] = useState<Group | null>(null);
  const pickerPopover = usePopover();

  const gridRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const refocusAfterDialog = useRef(false);

  const weeks = useMemo(() => weekRange(start, span), [start, span]);
  const meta = useMemo(() => weekMeta(weeks, thisWeek), [weeks, thisWeek]);

  const { entries, assignments, people, projects, peopleById, projectsById } = store;
  const model = useMemo(
    () =>
      buildModel(
        { entries, assignments, people, projects, peopleById, projectsById, thisWeek },
        weeks,
        grouping,
        mode,
        includePipeline,
      ),
    [entries, assignments, people, projects, peopleById, projectsById, thisWeek, weeks, grouping, mode, includePipeline],
  );

  const collapseKey = (g: Group) => `${grouping}:${g.id}`;
  const visibleRows = useMemo(
    () => model.groups.filter((g) => !collapsed.has(`${grouping}:${g.id}`)).flatMap((g) => g.rows.map((r) => r.key)),
    [model, collapsed, grouping],
  );

  // A selection can outlive its row (collapsed, removed, view switched); treat it as gone then.
  const activeSel = sel && model.rowByKey.has(sel.row) && visibleRows.includes(sel.row) ? sel : null;
  const selRow = activeSel ? model.rowByKey.get(activeSel.row) : undefined;
  const selLo = activeSel ? Math.min(activeSel.anchor, activeSel.focus) : -1;
  const selHi = activeSel ? Math.max(activeSel.anchor, activeSel.focus) : -1;

  useEffect(() => {
    if (dialog || !refocusAfterDialog.current) return;
    refocusAfterDialog.current = false;
    gridRef.current?.focus({ preventScroll: true });
  }, [dialog]);

  useEffect(() => {
    const stop = () => {
      dragging.current = false;
    };
    window.addEventListener("mouseup", stop);
    return () => window.removeEventListener("mouseup", stop);
  }, []);

  /** Changing what the grid shows invalidates cell positions, so the selection goes with it. */
  function resetting<T>(setter: (v: T) => void) {
    return (v: T) => {
      setSel(null);
      setEdit(null);
      setter(v);
    };
  }

  function shift(byWeeks: number) {
    setSel(null);
    setEdit(null);
    setStart((s) => addWeeks(s, byWeeks));
  }

  const focusGrid = () => gridRef.current?.focus({ preventScroll: true });

  function reveal(row: string, idx: number) {
    requestAnimationFrame(() => {
      gridRef.current
        ?.querySelector(`[data-row="${row}"][data-idx="${idx}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  function writeRange(row: PairRow, lo: number, hi: number, value: number | null) {
    const writes: CellWrite[] = [];
    for (let i = lo; i <= hi; i++) {
      if (row.cells[i].locked) continue;
      writes.push({
        personId: row.person.id,
        projectId: row.project.id,
        week: weeks[i],
        field: mode,
        // In the plan an empty week and a zero-hour week are the same thing. In actuals they are
        // not: 0 says "planned, but nothing happened", empty says "nothing logged".
        value: mode === "planned" && value === 0 ? null : value,
      });
    }
    store.setCells(writes);
  }

  function move(direction: Move, extend: boolean) {
    if (!activeSel || !selRow) return;
    if (direction === "left" || direction === "right") {
      const idx = activeSel.focus + (direction === "left" ? -1 : 1);
      if (idx < 0 || idx >= weeks.length || selRow.cells[idx].locked) return;
      setSel(extend ? { ...activeSel, focus: idx } : { row: activeSel.row, anchor: idx, focus: idx });
      reveal(activeSel.row, idx);
      return;
    }
    const at = visibleRows.indexOf(activeSel.row) + (direction === "up" ? -1 : 1);
    if (at < 0 || at >= visibleRows.length) return;
    setSel({ row: visibleRows[at], anchor: activeSel.focus, focus: activeSel.focus });
    reveal(visibleRows[at], activeSel.focus);
  }

  function startEdit(row: PairRow, idx: number, typed?: string) {
    const cell = row.cells[idx];
    if (cell.locked) return;
    setEdit({
      row: row.key,
      idx,
      initial: typed ?? editText(cell.hours, row.person.capacity, unit),
      selectAll: typed === undefined,
    });
  }

  function commitEdit(raw: string, then: Move | null) {
    setEdit(null);
    focusGrid();
    if (!edit || !activeSel || !selRow) return;
    const value = parseHoursInput(raw, selRow.person.capacity, unit === "percent");
    if (value === undefined) return; // Not a number: leave the cell as it was.
    writeRange(selRow, selLo, selHi, value);
    // After filling a run of weeks, stay on it; after a single cell, carry on to the next.
    if (then && selLo === selHi) move(then, false);
  }

  function cancelEdit() {
    setEdit(null);
    focusGrid();
  }

  /* ---------------------------------------------------------------- pointer */

  function cellAt(target: EventTarget): { row: string; idx: number } | null {
    const el = (target as HTMLElement).closest<HTMLElement>("[data-idx]");
    if (!el || !el.dataset.row) return null;
    return { row: el.dataset.row, idx: Number(el.dataset.idx) };
  }

  function onMouseDown(e: React.MouseEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest("input")) return;
    const at = cellAt(e.target);
    if (!at) return;
    e.preventDefault(); // No text selection while dragging; focus is moved by hand below.
    focusGrid(); // Blurs an open editor, which commits it.
    const row = model.rowByKey.get(at.row);
    if (!row || row.cells[at.idx].locked) {
      setSel(null);
      return;
    }
    if (e.shiftKey && activeSel && activeSel.row === at.row) setSel({ ...activeSel, focus: at.idx });
    else setSel({ row: at.row, anchor: at.idx, focus: at.idx });
    dragging.current = true;
  }

  function onMouseOver(e: React.MouseEvent) {
    if (!dragging.current) return;
    const at = cellAt(e.target);
    if (!at) return;
    setSel((s) => {
      if (!s || s.row !== at.row || s.focus === at.idx) return s;
      return model.rowByKey.get(s.row)?.cells[at.idx].locked ? s : { ...s, focus: at.idx };
    });
  }

  function onDoubleClick(e: React.MouseEvent) {
    const at = cellAt(e.target);
    const row = at && model.rowByKey.get(at.row);
    if (!at || !row) return;
    setSel({ row: at.row, anchor: at.idx, focus: at.idx });
    startEdit(row, at.idx);
  }

  /* ---------------------------------------------------------------- keyboard */

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.target !== gridRef.current) return; // Buttons, links and the editor handle their own keys.
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      store.undo();
      return;
    }
    if (!activeSel || !selRow) {
      if (e.key.startsWith("Arrow") && visibleRows.length > 0) {
        e.preventDefault();
        const idx = Math.max(0, weeks.indexOf(thisWeek));
        setSel({ row: visibleRows[0], anchor: idx, focus: idx });
        reveal(visibleRows[0], idx);
      }
      return;
    }
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown":
        e.preventDefault();
        move(e.key.slice(5).toLowerCase() as Move, e.shiftKey);
        return;
      case "Enter":
      case "F2":
        e.preventDefault();
        startEdit(selRow, activeSel.focus);
        return;
      case "Backspace":
      case "Delete":
        e.preventDefault();
        writeRange(selRow, selLo, selHi, null);
        return;
      case "Escape":
        setSel(null);
        return;
    }
    if (!mod && !e.altKey && /^[0-9.]$/.test(e.key)) {
      e.preventDefault();
      startEdit(selRow, activeSel.focus, e.key);
    }
  }

  /* ---------------------------------------------------------------- rows */

  const toggleGroup = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const requestRemove = useCallback(
    (row: PairRow) => {
      if (row.plannedAhead > 0) setDialog({ type: "remove", row });
      else store.unassign(row.person.id, row.project.id);
    },
    [store],
  );

  function selectNewRow(personId: number, projectId: number) {
    const idx = Math.max(0, weeks.indexOf(thisWeek));
    setSel({ row: `${personId}:${projectId}`, anchor: idx, focus: idx });
    focusGrid();
    // If a dialog is still open, it hands focus back to wherever it came from as it closes.
    // Take it again afterwards, so the new row can be typed into straight away.
    refocusAfterDialog.current = true;
  }

  function pick(group: Group, otherId: number) {
    const personId = group.person ? group.person.id : otherId;
    const projectId = group.project ? group.project.id : otherId;
    store.assign(personId, projectId);
    pickerPopover.close();
    selectNewRow(personId, projectId);
  }

  const allCollapsed = model.groups.length > 0 && model.groups.every((g) => collapsed.has(collapseKey(g)));

  /* ---------------------------------------------------------------- render */

  if (store.people.length === 0 && store.projects.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-xl rounded-2xl border border-line bg-surface">
          <EmptyState
            title="Plan your team's time"
            action={
              <>
                <Button variant="primary" onClick={() => setDialog({ type: "person" })}>
                  <Plus size={15} /> Add your first person
                </Button>
                <Button onClick={() => void store.loadSample()} disabled={store.saving}>
                  Explore with sample data
                </Button>
              </>
            }
          >
            Add the people on your team and the projects they work on, then lay out who is on what, week by week.
            Everything you schedule here becomes the record you can look back on later.
          </EmptyState>
        </div>
        {dialog?.type === "person" && <PersonDialog onClose={() => setDialog(null)} />}
      </div>
    );
  }

  const rangeLabel =
    yearOf(weeks[0]) === yearOf(weeks[weeks.length - 1])
      ? `${fmtDay(weeks[0])} – ${fmtDayYear(addWeeks(weeks[weeks.length - 1], 0))}`
      : `${fmtDayYear(weeks[0])} – ${fmtDayYear(weeks[weeks.length - 1])}`;

  const editor = edit ? (
    <CellEditor
      key={`${edit.row}:${edit.idx}`}
      initial={edit.initial}
      selectAll={edit.selectAll}
      onCommit={commitEdit}
      onCancel={cancelEdit}
    />
  ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pt-4 pb-3">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2">
        <Segmented
          label="Group rows by"
          value={grouping}
          onChange={resetting(setGrouping)}
          options={[
            { value: "person", label: "By person" },
            { value: "project", label: "By project" },
          ]}
        />
        <Segmented
          label="Hours shown"
          value={mode}
          onChange={resetting((next: AllocField) => {
            setMode(next);
            setStart(defaultStart(next, span, thisWeek));
          })}
          options={[
            { value: "planned", label: "Plan", title: "What is scheduled" },
            { value: "actual", label: "Actuals", title: "What really happened: log hours for weeks that are done" },
          ]}
        />
        <Segmented
          label="Units"
          value={unit}
          onChange={setUnit}
          options={[
            { value: "hours", label: "Hours" },
            { value: "percent", label: "%", title: "Share of each person's week" },
          ]}
        />
        <label className="ml-1 flex items-center gap-1.5 text-[13px] text-ink-2 select-none">
          <input
            type="checkbox"
            className="size-3.5 accent-(--ink)"
            checked={includePipeline}
            onChange={(e) => resetting(setIncludePipeline)(e.target.checked)}
          />
          Include pipeline
        </label>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="tnum hidden text-[13px] text-ink-2 xl:inline">{rangeLabel}</span>
          <div className="flex items-center">
            <IconButton label="Earlier" onClick={() => shift(-4)}>
              <ChevronLeft size={17} />
            </IconButton>
            <Button size="sm" variant="ghost" onClick={() => resetting(setStart)(defaultStart(mode, span, thisWeek))}>
              Today
            </Button>
            <IconButton label="Later" onClick={() => shift(4)}>
              <ChevronRight size={17} />
            </IconButton>
          </div>
          <Segmented
            label="Weeks shown"
            value={String(span)}
            onChange={resetting((v: string) => {
              // Keep the edge that matters in place: the past end for the plan, "now" for actuals.
              if (mode === "actual") setStart((s) => addWeeks(s, span - Number(v)));
              setSpan(Number(v));
            })}
            options={SPANS.map((n) => ({ value: String(n), label: `${n}w`, title: `Show ${n} weeks` }))}
          />
          <IconButton label="Undo last change (⌘Z)" disabled={!store.canUndo} onClick={store.undo}>
            <Undo2 size={16} />
          </IconButton>
          <Button variant="primary" onClick={() => setDialog({ type: "assign" })}>
            <Plus size={15} /> Assign time
          </Button>
        </div>
      </div>

      <div
        ref={gridRef}
        className="sg min-h-0 flex-1"
        style={{ "--sg-n": weeks.length } as React.CSSProperties}
        tabIndex={0}
        role="grid"
        aria-label={`Schedule, ${rangeLabel}`}
        onMouseDown={onMouseDown}
        onMouseOver={onMouseOver}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      >
        <div className="sg-row sg-head" role="row">
          <div className="sg-label h-11 justify-between gap-2 pr-2 pl-3">
            <span className="text-[13px] font-medium text-ink-2">
              {grouping === "person" ? plural(model.groups.length, "person", "people") : plural(model.groups.length, "project")}
            </span>
            <IconButton
              label={allCollapsed ? "Expand all" : "Collapse all"}
              onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(model.groups.map(collapseKey)))}
            >
              {allCollapsed ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />}
            </IconButton>
          </div>
          {meta.map((m, i) => (
            <div
              key={m.week}
              role="columnheader"
              className="sg-headcell flex h-11 flex-col items-center justify-center leading-tight"
              data-now={m.now || undefined}
              data-month-start={m.monthStart || undefined}
              title={`Week of ${fmtWeekSpan(m.week)}, ${yearOf(m.week)}${m.now ? " (this week)" : ""}`}
            >
              <span className="h-3.5 text-[10px] font-medium tracking-wide text-ink-3 uppercase">
                {i === 0 || m.monthStart ? fmtMonth(m.week) : ""}
              </span>
              <span className={cx("tnum text-[13px]", m.now ? "font-semibold text-accent-ink" : m.past ? "text-ink-3" : "text-ink-2")}>
                {Number(m.week.slice(8))}
              </span>
            </div>
          ))}
        </div>

        {model.groups.length === 0 && (
          <EmptyState
            title={grouping === "person" ? "No one on the team yet" : "No projects yet"}
            action={
              <Button variant="primary" onClick={() => setDialog({ type: grouping === "person" ? "person" : "project" })}>
                <Plus size={15} /> {grouping === "person" ? "Add a person" : "Add a project"}
              </Button>
            }
          >
            {grouping === "person"
              ? "Add the people whose time you're planning."
              : "Add the projects and customers your team works on."}
          </EmptyState>
        )}

        {model.groups.map((g) => {
          const key = collapseKey(g);
          const open = !collapsed.has(key);
          return (
            <div key={key} role="rowgroup">
              <GroupRow group={g} meta={meta} unit={unit} open={open} collapseKey={key} onToggle={toggleGroup} />
              {open &&
                g.rows.map((r) => {
                  const selected = activeSel?.row === r.key;
                  return (
                    <PairRowView
                      key={r.key}
                      row={r}
                      meta={meta}
                      unit={unit}
                      grouping={grouping}
                      actuals={mode === "actual"}
                      selLo={selected ? selLo : -1}
                      selHi={selected ? selHi : -1}
                      editIdx={edit && edit.row === r.key ? edit.idx : -1}
                      editor={edit && edit.row === r.key ? editor : null}
                      onRemove={requestRemove}
                    />
                  );
                })}
              {open && (
                <div className="sg-row sg-sub">
                  <div className="sg-label pl-10">
                    <button
                      type="button"
                      className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[13px] text-ink-2 hover:bg-ink/6 hover:text-ink"
                      onClick={(e) => {
                        setPicker(g);
                        pickerPopover.open(e.currentTarget);
                      }}
                    >
                      <Plus size={14} /> {grouping === "person" ? "Add project" : "Add person"}
                    </button>
                  </div>
                  {meta.map((m) => (
                    <div
                      key={m.week}
                      className="sg-cell"
                      data-past={m.past || undefined}
                      data-now={m.now || undefined}
                      data-month-start={m.monthStart || undefined}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {model.groups.length > 0 && <TeamRow team={model.team} meta={meta} />}
      </div>

      <StatusBar
        row={selRow}
        lo={selLo}
        hi={selHi}
        weeks={weeks}
        unit={unit}
        actuals={mode === "actual"}
      />

      <Popover anchor={pickerPopover.anchor} onClose={pickerPopover.close} width={300}>
        {picker && (
          <Picker
            group={picker}
            onPick={(id) => pick(picker, id)}
            onCreate={() => {
              pickerPopover.close();
              setDialog(picker.person ? { type: "project", forPerson: picker.person.id } : { type: "person", forProject: picker.project!.id });
            }}
          />
        )}
      </Popover>

      {dialog?.type === "assign" && (
        <AssignDialog
          onClose={() => setDialog(null)}
          personId={selRow?.person.id}
          projectId={selRow?.project.status !== "done" ? selRow?.project.id : undefined}
        />
      )}
      {dialog?.type === "person" && (
        <PersonDialog
          onClose={() => setDialog(null)}
          onCreated={(p) => {
            if (dialog.forProject != null) {
              store.assign(p.id, dialog.forProject);
              selectNewRow(p.id, dialog.forProject);
            }
          }}
        />
      )}
      {dialog?.type === "project" && (
        <ProjectDialog
          onClose={() => setDialog(null)}
          onCreated={(p) => {
            if (dialog.forPerson != null) {
              store.assign(dialog.forPerson, p.id);
              selectNewRow(dialog.forPerson, p.id);
            }
          }}
        />
      )}
      {dialog?.type === "remove" && (
        <ConfirmDialog
          title={`Take ${dialog.row.person.name} off ${dialog.row.project.name}?`}
          confirmLabel="Remove from project"
          danger
          onConfirm={() => store.unassign(dialog.row.person.id, dialog.row.project.id)}
          onClose={() => setDialog(null)}
        >
          The {fmtHours(dialog.row.plannedAhead)} planned from this week onward will be cleared. Earlier weeks stay as
          they are, so reports keep their history.
        </ConfirmDialog>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ rows */

function cellAttrs(m: WeekMeta) {
  return {
    "data-past": m.past || undefined,
    "data-now": m.now || undefined,
    "data-month-start": m.monthStart || undefined,
  };
}

const GroupRow = memo(function GroupRow({
  group,
  meta,
  unit,
  open,
  collapseKey,
  onToggle,
}: {
  group: Group;
  meta: WeekMeta[];
  unit: Unit;
  open: boolean;
  collapseKey: string;
  onToggle: (key: string) => void;
}) {
  const { person, project } = group;
  return (
    <div className="sg-row sg-group" role="row">
      <div className="sg-label gap-2 pr-3 pl-1.5">
        <IconButton
          label={open ? "Collapse" : "Expand"}
          aria-expanded={open}
          onClick={() => onToggle(collapseKey)}
          className="size-6!"
        >
          <ChevronDown size={15} className={cx("transition-transform", !open && "-rotate-90")} />
        </IconButton>
        {person ? (
          <>
            <Avatar name={person.name} />
            <Link href={`/people/${person.id}`} className="min-w-0 leading-tight hover:underline">
              <span className="block truncate font-medium">{person.name}</span>
              <span className="block truncate text-xs text-ink-2">
                {person.role || "—"} · {fmtNum(person.capacity)}h
              </span>
            </Link>
            {person.archived && <Badge>Archived</Badge>}
          </>
        ) : project ? (
          <>
            <Dot color={project.color} className="mx-1" />
            <Link href={`/projects/${project.id}`} className="min-w-0 leading-tight hover:underline">
              <span className="block truncate font-medium">{project.name}</span>
              <span className="block truncate text-xs text-ink-2">{project.client || "—"}</span>
            </Link>
            {project.status === "pipeline" && <Badge tone="accent">Pipeline</Badge>}
            {project.status === "done" && <Badge>Done</Badge>}
          </>
        ) : null}
      </div>
      {meta.map((m, i) => {
        const pw = group.personWeeks?.[i];
        if (!pw) {
          const total = group.totals[i];
          return (
            <div key={m.week} className="sg-cell font-medium" role="gridcell" {...cellAttrs(m)} title={total ? `${fmtWeekSpan(m.week)}: ${fmtHours(total)}` : undefined}>
              {total > 0 ? fmtNum(total) : <span className="text-ink-3">·</span>}
            </div>
          );
        }
        const available = pw.capacity - pw.leave;
        const over = pw.work > available + 0.001 && pw.work > 0;
        const off = available <= 0 && pw.work === 0;
        const text = off
          ? "Off"
          : pw.work === 0
            ? "–"
            : unit === "percent"
              ? fmtPct(available > 0 ? pw.work / available : Infinity)
              : fmtNum(pw.work);
        const title =
          `${fmtWeekSpan(m.week)}: ${fmtHours(pw.work)} of ${fmtHours(Math.max(0, available))} available` +
          (pw.leave > 0 ? ` (${fmtHours(pw.leave)} time off)` : "") +
          (over ? ` · ${fmtHours(pw.work - available)} over` : available > pw.work ? ` · ${fmtHours(available - pw.work)} free` : "") +
          pw.segments.map((s) => `\n${s.label}: ${fmtHours(s.value)}`).join("");
        return (
          <div
            key={m.week}
            role="gridcell"
            className={cx("sg-cell flex-col gap-1 px-1.5", over && "bg-critical/10")}
            {...cellAttrs(m)}
            title={title}
          >
            <span
              className={cx(
                "leading-none",
                over ? "font-semibold text-critical-ink" : pw.work === 0 ? "text-ink-3" : "font-medium",
              )}
            >
              {text}
              {over && <span aria-label="over capacity">!</span>}
            </span>
            <MixBar segments={pw.segments} total={pw.capacity} height={4} />
          </div>
        );
      })}
    </div>
  );
});

const PairRowView = memo(function PairRowView({
  row,
  meta,
  unit,
  grouping,
  actuals,
  selLo,
  selHi,
  editIdx,
  editor,
  onRemove,
}: {
  row: PairRow;
  meta: WeekMeta[];
  unit: Unit;
  grouping: GroupBy;
  actuals: boolean;
  selLo: number;
  selHi: number;
  editIdx: number;
  editor: React.ReactNode;
  onRemove: (row: PairRow) => void;
}) {
  const { person, project } = row;
  return (
    <div className="sg-row sg-sub" role="row">
      <div className="sg-label gap-2 pr-1.5 pl-10" role="rowheader">
        {grouping === "person" ? (
          <>
            <Dot color={project.color} />
            <Link href={`/projects/${project.id}`} className="min-w-0 truncate text-[13px] hover:underline">
              {project.name}
              {project.client && project.client !== "Internal" && (
                <span className="text-ink-2"> · {project.client}</span>
              )}
            </Link>
            {project.status === "pipeline" && <Badge tone="accent">Pipeline</Badge>}
          </>
        ) : (
          <>
            <Avatar name={person.name} size={20} />
            <Link href={`/people/${person.id}`} className="min-w-0 truncate text-[13px] hover:underline">
              {person.name}
            </Link>
          </>
        )}
        {!row.assigned && <Badge>Past</Badge>}
        {row.assigned && (
          <IconButton
            label={`Take ${person.name} off ${project.name}`}
            className="sg-row-action ml-auto size-6!"
            onClick={() => onRemove(row)}
          >
            <X size={14} />
          </IconButton>
        )}
      </div>
      {row.cells.map((cell, i) => {
        const m = meta[i];
        const inSel = i >= selLo && i <= selHi;
        const selAttr = !inSel ? undefined : selLo === selHi ? "single" : i === selLo ? "start" : i === selHi ? "end" : "mid";
        return (
          <div
            key={m.week}
            role="gridcell"
            aria-selected={inSel}
            className={cx("sg-cell sg-edit", cell.fallback && "text-ink-3")}
            data-row={row.key}
            data-idx={i}
            data-sel={selAttr}
            data-locked={cell.locked || undefined}
            {...cellAttrs(m)}
            title={cellTitle(cell, m, actuals)}
          >
            {cellText(cell.hours, person.capacity, unit)}
            {cell.differs && <span className="sg-tick" aria-hidden />}
            {editIdx === i && editor}
          </div>
        );
      })}
    </div>
  );
});

function cellTitle(cell: CellModel, m: WeekMeta, actuals: boolean): string | undefined {
  if (!actuals) return undefined;
  if (cell.locked) return "This week hasn't happened yet";
  if (cell.differs) return `Logged ${fmtHours(cell.hours ?? 0)} · planned ${fmtHours(cell.planned ?? 0)}`;
  if (cell.fallback) return `Nothing logged for ${fmtWeekSpan(m.week)}: showing the ${fmtHours(cell.planned ?? 0)} planned`;
  return undefined;
}

function TeamRow({ team, meta }: { team: TeamWeek[]; meta: WeekMeta[] }) {
  return (
    <div className="sg-row sg-foot" role="row">
      <div className="sg-label h-10 pl-3 text-[13px] font-medium" role="rowheader">
        Team utilisation
      </div>
      {meta.map((m, i) => {
        const { work, available } = team[i];
        const ratio = available > 0 ? work / available : 0;
        const over = ratio > 1.0001;
        return (
          <div
            key={m.week}
            role="gridcell"
            className={cx("sg-cell h-10 text-[13px]", over ? "font-semibold text-critical-ink" : "text-ink-2")}
            {...cellAttrs(m)}
            title={`${fmtWeekSpan(m.week)}: ${fmtHours(work)} scheduled of ${fmtHours(available)} available${
              available > work ? ` · ${fmtHours(available - work)} free` : ""
            }`}
          >
            {available > 0 ? fmtPct(ratio) : "–"}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ editor */

function CellEditor({
  initial,
  selectAll,
  onCommit,
  onCancel,
}: {
  initial: string;
  selectAll: boolean;
  onCommit: (raw: string, then: Move | null) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (selectAll) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [selectAll]);

  const finish = (then: Move | null) => {
    if (done.current) return;
    done.current = true;
    onCommit(ref.current?.value ?? "", then);
  };

  return (
    <input
      ref={ref}
      className="sg-input"
      defaultValue={initial}
      inputMode="decimal"
      aria-label="Hours"
      onBlur={() => finish(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(e.shiftKey ? "up" : "down");
        } else if (e.key === "Tab") {
          e.preventDefault();
          finish(e.shiftKey ? "left" : "right");
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          finish(e.key === "ArrowUp" ? "up" : "down");
        } else if (e.key === "Escape") {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
    />
  );
}

/* ------------------------------------------------------------------ status bar */

function StatusBar({
  row,
  lo,
  hi,
  weeks,
  unit,
  actuals,
}: {
  row: PairRow | undefined;
  lo: number;
  hi: number;
  weeks: string[];
  unit: Unit;
  actuals: boolean;
}) {
  let left: React.ReactNode;
  if (row && lo >= 0) {
    const count = hi - lo + 1;
    const total = row.cells.slice(lo, hi + 1).reduce((s, c) => s + (c.hours ?? 0), 0);
    left = (
      <>
        <span className="font-medium text-ink">{row.person.name}</span> on{" "}
        <span className="font-medium text-ink">{row.project.name}</span>
        {" · "}
        {count === 1 ? `week of ${fmtWeekSpan(weeks[lo])}` : `${fmtDay(weeks[lo])} – ${fmtDay(addWeeks(weeks[hi], 0))}, ${count} weeks`}
        {" · "}
        <span className="tnum">{fmtHours(total)}</span>
        {count > 1 && " in total"}
        <span className="hidden lg:inline">
          {" · "}type {unit === "percent" ? "a percentage" : "hours"} to fill {count > 1 ? "the selection" : "it"}, Delete
          to clear
        </span>
      </>
    );
  } else {
    left = actuals
      ? "Actuals: log what really happened in weeks that are done. Grey numbers are the plan, shown where nothing has been logged yet."
      : "Click a cell and type hours. Drag or Shift-click across weeks to fill a run. Arrow keys move, ⌘Z undoes.";
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-1 px-1 text-[13px] text-ink-2">
      <div className="min-w-0">{left}</div>
      <div className="flex items-center gap-4">
        <span className="flex items-center gap-1.5">
          <span className="rounded bg-critical/12 px-1 font-semibold text-critical-ink">44!</span> over capacity
        </span>
        {actuals && (
          <span className="flex items-center gap-1.5">
            <span className="relative inline-block size-4 rounded-sm bg-ink/6">
              <span className="sg-tick" />
            </span>
            differs from plan
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ add-row picker */

function Picker({ group, onPick, onCreate }: { group: Group; onPick: (id: number) => void; onCreate: () => void }) {
  const store = useStore();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);

  const forPerson = !!group.person;
  const taken = new Set(group.rows.filter((r) => r.assigned).map((r) => (forPerson ? r.project.id : r.person.id)));
  const q = query.trim().toLowerCase();

  const options = forPerson
    ? store.projects
        .filter((p) => !p.archived && p.status !== "done" && !taken.has(p.id))
        .filter((p) => !q || `${p.name} ${p.client}`.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, primary: p.name, secondary: p.client, icon: <Dot color={p.color} /> }))
    : store.people
        .filter((p) => !p.archived && !taken.has(p.id))
        .filter((p) => !q || `${p.name} ${p.role}`.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, primary: p.name, secondary: p.role, icon: <Avatar name={p.name} size={20} /> }));

  const active = Math.min(cursor, Math.max(0, options.length - 1));

  return (
    <div className="flex max-h-[inherit] flex-col">
      <div className="border-b border-line p-2">
        <input
          autoFocus
          className="control h-8!"
          placeholder={forPerson ? "Find a project…" : "Find a person…"}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor(Math.min(options.length - 1, active + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor(Math.max(0, active - 1));
            } else if (e.key === "Enter" && options[active]) {
              e.preventDefault();
              onPick(options[active].id);
            }
          }}
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-1" role="listbox">
        {options.map((o, i) => (
          <li key={o.id} role="option" aria-selected={i === active}>
            <button
              type="button"
              className={cx(
                "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]",
                i === active ? "bg-ink/7" : "hover:bg-ink/4",
              )}
              onMouseEnter={() => setCursor(i)}
              onClick={() => onPick(o.id)}
            >
              {o.icon}
              <span className="min-w-0 truncate">
                {o.primary}
                {o.secondary && <span className="text-ink-2"> · {o.secondary}</span>}
              </span>
            </button>
          </li>
        ))}
        {options.length === 0 && (
          <li className="px-2 py-3 text-center text-[13px] text-ink-2">
            {q ? "Nothing matches." : forPerson ? "Already on every active project." : "Everyone is already on this."}
          </li>
        )}
      </ul>
      <div className="border-t border-line p-1">
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-ink-2 hover:bg-ink/4 hover:text-ink"
          onClick={onCreate}
        >
          <Plus size={14} /> {forPerson ? "New project…" : "New person…"}
        </button>
      </div>
    </div>
  );
}
