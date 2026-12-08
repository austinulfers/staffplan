"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Page } from "@/components/app-shell";
import { BarCell, WeeklyChart, type ChartSeries } from "@/components/charts";
import { ProjectDialog } from "@/components/forms";
import { ActionsMenu } from "@/components/menu";
import { Avatar, Button, Card, ConfirmDialog, Dot, EmptyState, StatTile } from "@/components/ui";
import { fmtHours, fmtPct, fmtSigned, plural } from "@/lib/format";
import { bucketize, emptyTally, planAccuracy, tallyBy } from "@/lib/report";
import { hoursOf } from "@/lib/stats";
import { useStore } from "@/lib/store";
import { KIND_LABEL, SERIES_COLORS } from "@/lib/types";
import { addDays, fmtDayYear } from "@/lib/weeks";
import { StatusBadge, spanText } from "./projects-view";

const MAX_SERIES = 7;

export function ProjectDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const store = useStore();
  const projectId = Number(params.id);
  const project = store.projectsById.get(projectId);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { entries, thisWeek, peopleById } = store;
  const stats = useMemo(() => {
    const mine = entries.filter((e) => e.projectId === projectId);
    const byPerson = tallyBy(mine, (e) => e.personId, thisWeek);
    const total = emptyTally();
    const hoursAt = new Map<string, number>();
    const weeksWorked = new Set<string>();
    for (const e of mine) {
      const h = hoursOf(e);
      if (h <= 0) continue;
      hoursAt.set(`${e.personId}:${e.week}`, h);
      if (e.week < thisWeek) {
        total.toDate += h;
        weeksWorked.add(e.week);
      } else total.ahead += h;
      if (!total.first || e.week < total.first) total.first = e.week;
      if (!total.last || e.week > total.last) total.last = e.week;
    }
    const accuracy = planAccuracy(mine.filter((e) => e.week < thisWeek));
    const people = [...byPerson.entries()]
      .map(([id, t]) => ({ id, tally: t, hours: t.toDate + t.ahead }))
      .filter((p) => p.hours > 0)
      .sort((a, b) => b.hours - a.hours);
    return { total, byPerson, hoursAt, weeksWorked: weeksWorked.size, accuracy, people };
  }, [entries, projectId, thisWeek]);

  if (!project) {
    return (
      <Page title="Project not found" back={{ href: "/projects", label: "Projects" }}>
        <Card>
          <EmptyState title="This project doesn't exist">It may have been deleted.</EmptyState>
        </Card>
      </Page>
    );
  }

  const { total, people, accuracy } = stats;
  const forecast = total.toDate + total.ahead;
  const budget = project.budgetHours;
  const overBudget = budget != null && budget > 0 && forecast > budget;

  // Up to seven people get their own colour (in a stable order, so a person keeps theirs); the rest fold into "Other".
  const named = people.slice(0, people.length > MAX_SERIES + 1 ? MAX_SERIES : MAX_SERIES + 1);
  const rest = people.slice(named.length);
  const series: ChartSeries[] = [...named]
    .sort((a, b) => a.id - b.id)
    .map((p, i) => ({ key: p.id, label: peopleById.get(p.id)?.name ?? "Someone", color: SERIES_COLORS[i] }));
  if (rest.length > 0) series.push({ key: "other", label: `${rest.length} others`, color: "gray" });
  const restIds = rest.map((p) => p.id);
  const valueAt = (key: string | number, week: string) =>
    key === "other"
      ? restIds.reduce((s, id) => s + (stats.hoursAt.get(`${id}:${week}`) ?? 0), 0)
      : (stats.hoursAt.get(`${key}:${week}`) ?? 0);

  const variance = accuracy.logged - accuracy.planned;
  const maxPersonHours = Math.max(...people.map((p) => p.hours), 0);

  return (
    <Page
      back={{ href: "/projects", label: "Projects" }}
      title={
        <span className="flex items-center gap-2.5">
          <Dot color={project.color} className="size-3.5!" />
          {project.name}
        </span>
      }
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {project.client && <span>{project.client}</span>}
          {project.client && <span aria-hidden>·</span>}
          <span>{KIND_LABEL[project.kind]}</span>
          <StatusBadge project={project} />
          {(project.startDate || project.endDate) && (
            <span>
              {project.startDate ? fmtDayYear(project.startDate) : "…"} – {project.endDate ? fmtDayYear(project.endDate) : "ongoing"}
            </span>
          )}
        </span>
      }
      actions={
        <>
          <Button onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit
          </Button>
          <ActionsMenu
            items={[
              project.status === "done"
                ? { label: "Reopen project", onSelect: () => store.updateProject(project.id, { status: "active" }) }
                : { label: "Mark as done", onSelect: () => store.updateProject(project.id, { status: "done" }) },
              project.archived
                ? { label: "Unarchive", onSelect: () => store.updateProject(project.id, { archived: false }) }
                : { label: "Archive", onSelect: () => store.updateProject(project.id, { archived: true }) },
              { label: "Delete project…", danger: true, onSelect: () => setConfirmDelete(true) },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Hours to date"
          value={fmtHours(total.toDate)}
          sub={
            total.toDate > 0 && total.first
              ? `${plural(stats.weeksWorked, "week")} of work since ${fmtDayYear(total.first)}`
              : "Nothing worked yet"
          }
        />
        <StatTile
          label="Still scheduled"
          value={fmtHours(total.ahead)}
          sub={total.ahead > 0 && total.last ? `through ${fmtDayYear(addDays(total.last, 4))}` : "Nothing planned ahead"}
        />
        {budget != null && budget > 0 ? (
          <StatTile
            label="Budget used"
            value={fmtPct(total.toDate / budget)}
            tone={overBudget ? "critical" : undefined}
            sub={
              overBudget
                ? `Heading for ${fmtPct(forecast / budget)}: ${fmtHours(forecast)} against a ${fmtHours(budget)} budget`
                : `${fmtHours(total.toDate)} of ${fmtHours(budget)}; ${fmtHours(forecast)} with what's scheduled`
            }
          />
        ) : (
          <StatTile label="Expected total" value={fmtHours(forecast)} sub="To date plus scheduled. No budget set." />
        )}
        <StatTile
          label="Logged against plan"
          value={accuracy.planned > 0 ? fmtSigned((variance / accuracy.planned) * 100, "%") : "–"}
          sub={
            accuracy.coverage === 0
              ? "No actual hours logged, so figures use the plan"
              : `${fmtHours(accuracy.logged)} logged where ${fmtHours(accuracy.planned)} was planned`
          }
        />
      </div>

      <div className="mt-4">
        <WeeklyChart
          title="Hours over time"
          subtitle={
            total.first && total.last ? `Who put time in, and when. ${spanText(total.first, total.last)}.` : undefined
          }
          buckets={total.first && total.last ? bucketize(total.first, total.last) : []}
          series={series}
          value={valueAt}
          thisWeek={thisWeek}
        />
      </div>

      <Card className="mt-4 overflow-x-auto">
        <h3 className="px-4 pt-3.5 pb-2 font-semibold">People</h3>
        {people.length === 0 ? (
          <EmptyState title="No time on this project yet">
            Assign people on the <Link href="/" className="underline">schedule</Link> and their hours will show up here.
          </EmptyState>
        ) : (
          <table className="w-full min-w-[640px] text-left">
            <thead className="text-[13px] text-ink-2">
              <tr className="border-b border-line">
                <th className="py-2 pr-3 pl-4 font-medium">Person</th>
                <th className="px-3 py-2 text-right font-medium">To date</th>
                <th className="px-3 py-2 text-right font-medium">Scheduled</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 text-right font-medium">Share</th>
                <th className="py-2 pr-4 pl-3 font-medium">Active</th>
              </tr>
            </thead>
            <tbody className="table-rows">
              {people.map(({ id, tally, hours }) => {
                const person = peopleById.get(id);
                if (!person) return null;
                return (
                  <tr key={id}>
                    <td className="py-2 pr-3 pl-4">
                      <Link href={`/people/${id}`} className="group flex items-center gap-2.5">
                        <Avatar name={person.name} size={26} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium group-hover:underline">{person.name}</span>
                          <span className="block truncate text-[13px] text-ink-2">{person.role}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="tnum px-3 py-2 text-right">{fmtHours(tally.toDate)}</td>
                    <td className="tnum px-3 py-2 text-right text-ink-2">{tally.ahead > 0 ? fmtHours(tally.ahead) : "–"}</td>
                    <td className="px-3 py-2">
                      <BarCell value={hours} max={maxPersonHours} />
                    </td>
                    <td className="tnum px-3 py-2 text-right">{fmtPct(forecast > 0 ? hours / forecast : 0)}</td>
                    <td className="tnum py-2 pr-4 pl-3 text-[13px] whitespace-nowrap text-ink-2">
                      {spanText(tally.first, tally.last)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {project.notes && (
        <Card className="mt-4 p-4">
          <h3 className="mb-1 font-semibold">Notes</h3>
          <p className="max-w-prose whitespace-pre-wrap text-ink-2">{project.notes}</p>
        </Card>
      )}

      {editing && <ProjectDialog project={project} onClose={() => setEditing(false)} />}
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${project.name}?`}
          confirmLabel="Delete project"
          danger
          onConfirm={() => {
            store.removeProject(project.id);
            router.push("/projects");
          }}
          onClose={() => setConfirmDelete(false)}
        >
          This permanently removes the project and all {fmtHours(forecast)} recorded against it, so it disappears from
          every report. To keep the history, archive it or mark it as done instead.
        </ConfirmDialog>
      )}
    </Page>
  );
}
