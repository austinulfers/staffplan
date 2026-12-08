"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Page } from "@/components/app-shell";
import { BarCell, RangeFilter, WeeklyChart, useRange, type ChartSeries } from "@/components/charts";
import { PersonDialog } from "@/components/forms";
import { ActionsMenu } from "@/components/menu";
import { Avatar, Badge, Button, Card, ConfirmDialog, Dot, EmptyState, StatTile } from "@/components/ui";
import { fmtHours, fmtNum, fmtPct } from "@/lib/format";
import { bucketize } from "@/lib/report";
import { capacityInRange, hoursOf, type Span } from "@/lib/stats";
import { useStore } from "@/lib/store";
import { weeksBetween } from "@/lib/weeks";

const MAX_SERIES = 7;

export function PersonDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const store = useStore();
  const personId = Number(params.id);
  const person = store.peopleById.get(personId);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { entries, thisWeek, projectsById } = store;
  const mine = useMemo(() => entries.filter((e) => e.personId === personId && hoursOf(e) > 0), [entries, personId]);
  const span = useMemo<Span | undefined>(() => {
    if (mine.length === 0) return undefined;
    let first = mine[0].week;
    let last = mine[0].week;
    for (const e of mine) {
      if (e.week < first) first = e.week;
      if (e.week > last) last = e.week;
    }
    return { first, last };
  }, [mine]);

  const { state, setState, range } = useRange("13w", thisWeek, span?.first ?? null);

  const stats = useMemo(() => {
    let work = 0;
    let leave = 0;
    let customer = 0;
    const byProject = new Map<number, number>();
    const hoursAt = new Map<string, number>();
    const leaveAt = new Map<string, number>();
    for (const e of mine) {
      if (e.week < range.from || e.week > range.to) continue;
      const project = projectsById.get(e.projectId);
      if (!project) continue;
      const h = hoursOf(e);
      if (project.kind === "leave") {
        leave += h;
        leaveAt.set(e.week, (leaveAt.get(e.week) ?? 0) + h);
        continue;
      }
      work += h;
      if (project.kind === "customer") customer += h;
      byProject.set(project.id, (byProject.get(project.id) ?? 0) + h);
      hoursAt.set(`${project.id}:${e.week}`, h);
    }
    const ranked = [...byProject.entries()].sort((a, b) => b[1] - a[1]);
    return { work, leave, customer, ranked, hoursAt, leaveAt };
  }, [mine, range.from, range.to, projectsById]);

  if (!person) {
    return (
      <Page title="Person not found" back={{ href: "/people", label: "People" }}>
        <Card>
          <EmptyState title="This person doesn't exist">They may have been deleted.</EmptyState>
        </Card>
      </Page>
    );
  }

  const gross = capacityInRange(person, span, range.from, range.to);
  const available = Math.max(0, gross - stats.leave);
  const weeksCounted = gross > 0 ? gross / person.capacity : weeksBetween(range.from, range.to) + 1;

  const named = stats.ranked.slice(0, stats.ranked.length > MAX_SERIES + 1 ? MAX_SERIES : MAX_SERIES + 1);
  const rest = stats.ranked.slice(named.length).map(([id]) => id);
  const series: ChartSeries[] = named.flatMap(([id]) => {
    const project = projectsById.get(id);
    return project ? [{ key: id, label: project.name, color: project.color }] : [];
  });
  if (rest.length > 0) series.push({ key: "other", label: `${rest.length} others`, color: "gray" });
  const valueAt = (key: string | number, week: string) =>
    key === "other"
      ? rest.reduce((s, id) => s + (stats.hoursAt.get(`${id}:${week}`) ?? 0), 0)
      : (stats.hoursAt.get(`${key}:${week}`) ?? 0);
  const capacityAt = (week: string) =>
    span && week >= span.first ? Math.max(0, person.capacity - (stats.leaveAt.get(week) ?? 0)) : 0;

  const maxHours = Math.max(...stats.ranked.map(([, h]) => h), 0);

  return (
    <Page
      back={{ href: "/people", label: "People" }}
      title={
        <span className="flex items-center gap-3">
          <Avatar name={person.name} size={36} />
          {person.name}
          {person.archived && <Badge>Archived</Badge>}
        </span>
      }
      subtitle={`${person.role ? `${person.role} · ` : ""}${fmtNum(person.capacity)} hours a week`}
      actions={
        <>
          <RangeFilter state={state} onChange={setState} range={range} />
          <Button onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit
          </Button>
          <ActionsMenu
            items={[
              person.archived
                ? { label: "Unarchive", onSelect: () => store.updatePerson(person.id, { archived: false }) }
                : { label: "Archive (left the team)", onSelect: () => store.updatePerson(person.id, { archived: true }) },
              { label: "Delete person…", danger: true, onSelect: () => setConfirmDelete(true) },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Hours worked"
          value={fmtHours(stats.work)}
          sub={weeksCounted > 0 ? `${fmtHours(stats.work / weeksCounted)} a week on average` : undefined}
        />
        <StatTile
          label="Utilisation"
          value={available > 0 ? fmtPct(stats.work / available) : "–"}
          tone={available > 0 && stats.work / available > 1.0001 ? "critical" : undefined}
          sub={available > 0 ? `of the ${fmtHours(available)} they had available` : "No capacity in this period"}
        />
        <StatTile
          label="On customer work"
          value={stats.work > 0 ? fmtPct(stats.customer / stats.work) : "–"}
          sub={`${fmtHours(stats.customer)} customer · ${fmtHours(stats.work - stats.customer)} internal`}
        />
        <StatTile label="Time off" value={fmtHours(stats.leave)} sub="Taken out of available hours" />
      </div>

      <div className="mt-4">
        <WeeklyChart
          title="Where their time went"
          subtitle="Hours by project, against the hours they had available each week."
          buckets={bucketize(range.from, range.to)}
          series={series}
          value={valueAt}
          thisWeek={thisWeek}
          capacity={capacityAt}
        />
      </div>

      <Card className="mt-4 overflow-x-auto">
        <h3 className="px-4 pt-3.5 pb-2 font-semibold">Projects</h3>
        {stats.ranked.length === 0 ? (
          <EmptyState title="No project time in this period">
            {span && span.first >= thisWeek
              ? "Everything scheduled for them is still ahead. Switch the range to “Next 13 weeks” to see it."
              : "Try a longer range."}
          </EmptyState>
        ) : (
          <table className="w-full min-w-[560px] text-left">
            <thead className="text-[13px] text-ink-2">
              <tr className="border-b border-line">
                <th className="py-2 pr-3 pl-4 font-medium">Project</th>
                <th className="px-3 py-2 font-medium">Customer</th>
                <th className="px-3 py-2 text-right font-medium">Hours</th>
                <th className="py-2 pr-4 pl-3 text-right font-medium">Share of their time</th>
              </tr>
            </thead>
            <tbody className="table-rows">
              {stats.ranked.map(([id, hours]) => {
                const project = projectsById.get(id);
                if (!project) return null;
                return (
                  <tr key={id}>
                    <td className="py-2 pr-3 pl-4">
                      <Link href={`/projects/${id}`} className="group flex items-center gap-2.5">
                        <Dot color={project.color} />
                        <span className="truncate font-medium group-hover:underline">{project.name}</span>
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-ink-2">{project.client || "–"}</td>
                    <td className="px-3 py-2">
                      <BarCell value={hours} max={maxHours} />
                    </td>
                    <td className="tnum py-2 pr-4 pl-3 text-right">{fmtPct(stats.work > 0 ? hours / stats.work : 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {editing && <PersonDialog person={person} onClose={() => setEditing(false)} />}
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${person.name}?`}
          confirmLabel="Delete person"
          danger
          onConfirm={() => {
            store.removePerson(person.id);
            router.push("/people");
          }}
          onClose={() => setConfirmDelete(false)}
        >
          This permanently removes them and every hour recorded for them, so project totals will drop. If they have
          left the team, archive them instead: their history stays in the reports.
        </ConfirmDialog>
      )}
    </Page>
  );
}
