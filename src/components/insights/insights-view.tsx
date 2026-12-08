"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Page } from "@/components/app-shell";
import { BarCell, RangeFilter, WeeklyChart, rangeText, useRange, type ChartSeries } from "@/components/charts";
import { Avatar, Button, Card, Dot, EmptyState, Meter, MixBar, Segmented, StatTile, type MixSegment } from "@/components/ui";
import { fmtHours, fmtPct, fmtSigned, plural } from "@/lib/format";
import { bucketize, planAccuracy, toCsv, type PlanAccuracy } from "@/lib/report";
import { capacityInRange, hoursOf, spansBy, type Entry } from "@/lib/stats";
import { useStore } from "@/lib/store";
import type { ProjectKind } from "@/lib/types";
import { weeksBetween } from "@/lib/weeks";

type Scope = "all" | Exclude<ProjectKind, "leave">;

const MAX_SERIES = 7;

interface ProjectRow {
  id: number;
  hours: number;
  people: Set<number>;
  entries: Entry[];
  accuracy?: PlanAccuracy;
}

interface PersonRow {
  id: number;
  work: number;
  leave: number;
  customer: number;
  byProject: Map<number, number>;
}

export function InsightsView() {
  const store = useStore();
  const { entries, thisWeek, projectsById, peopleById, people } = store;
  const [scope, setScope] = useState<Scope>("all");

  const earliest = useMemo(() => {
    let first: string | null = null;
    for (const e of entries) if (hoursOf(e) > 0 && (first == null || e.week < first)) first = e.week;
    return first;
  }, [entries]);
  const spans = useMemo(() => spansBy(entries, (e) => e.personId), [entries]);

  const { state, setState, range } = useRange("13w", thisWeek, earliest);

  const stats = useMemo(() => {
    const inRange: Entry[] = [];
    const projects = new Map<number, ProjectRow>();
    const persons = new Map<number, PersonRow>();
    const hoursAt = new Map<string, number>();
    let work = 0;
    let customer = 0;
    let internal = 0;

    const personRow = (id: number) => {
      let row = persons.get(id);
      if (!row) persons.set(id, (row = { id, work: 0, leave: 0, customer: 0, byProject: new Map() }));
      return row;
    };

    for (const e of entries) {
      if (e.week < range.from || e.week > range.to) continue;
      const project = projectsById.get(e.projectId);
      if (!project || !peopleById.has(e.personId)) continue;
      const h = hoursOf(e);
      if (project.kind === "leave") {
        // Time off is never "work", but it always shrinks what a person had available.
        if (h > 0) personRow(e.personId).leave += h;
        continue;
      }
      if (project.kind === "customer") customer += h;
      else internal += h;
      if (scope !== "all" && project.kind !== scope) continue;
      inRange.push(e);
      if (h <= 0) continue;
      work += h;

      let row = projects.get(project.id);
      if (!row) projects.set(project.id, (row = { id: project.id, hours: 0, people: new Set(), entries: [] }));
      row.hours += h;
      row.people.add(e.personId);
      row.entries.push(e);

      const p = personRow(e.personId);
      p.work += h;
      if (project.kind === "customer") p.customer += h;
      p.byProject.set(project.id, (p.byProject.get(project.id) ?? 0) + h);

      const key = `${project.id}:${e.week}`;
      hoursAt.set(key, (hoursAt.get(key) ?? 0) + h);
    }

    const projectRows = [...projects.values()].sort((a, b) => b.hours - a.hours);
    for (const row of projectRows) row.accuracy = planAccuracy(row.entries.filter((e) => e.week < thisWeek));

    return {
      inRange,
      work,
      customer,
      internal,
      hoursAt,
      projectRows,
      persons,
      accuracy: planAccuracy(inRange.filter((e) => e.week < thisWeek)),
    };
  }, [entries, range.from, range.to, scope, projectsById, peopleById, thisWeek]);

  const weeks = weeksBetween(range.from, range.to) + 1;

  // Everyone who had capacity in the period gets a row, including people with nothing scheduled.
  const personRows = people
    .map((person) => {
      const row = stats.persons.get(person.id) ?? { id: person.id, work: 0, leave: 0, customer: 0, byProject: new Map<number, number>() };
      const available = Math.max(0, capacityInRange(person, spans.get(person.id), range.from, range.to) - row.leave);
      return { person, ...row, available };
    })
    .filter((r) => r.work > 0 || (r.available > 0 && !r.person.archived))
    .sort((a, b) => b.work - a.work);

  const totalAvailable = personRows.reduce((s, r) => s + r.available, 0);
  const totalLeave = personRows.reduce((s, r) => s + r.leave, 0);

  const named = stats.projectRows.slice(0, stats.projectRows.length > MAX_SERIES + 1 ? MAX_SERIES : MAX_SERIES + 1);
  const rest = stats.projectRows.slice(named.length).map((r) => r.id);
  const series: ChartSeries[] = named.flatMap((r) => {
    const project = projectsById.get(r.id);
    return project ? [{ key: r.id, label: project.name, color: project.color }] : [];
  });
  if (rest.length > 0) series.push({ key: "other", label: `${rest.length} others`, color: "gray" });
  const valueAt = (key: string | number, week: string) =>
    key === "other"
      ? rest.reduce((s, id) => s + (stats.hoursAt.get(`${id}:${week}`) ?? 0), 0)
      : (stats.hoursAt.get(`${key}:${week}`) ?? 0);

  const maxProjectHours = Math.max(...stats.projectRows.map((r) => r.hours), 0);
  const variance = stats.accuracy.logged - stats.accuracy.planned;
  const allWork = stats.customer + stats.internal;

  function exportCsv() {
    const blob = new Blob([toCsv(stats.inRange, peopleById, projectsById)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `staffplan-${range.from}-to-${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Page
      title="Insights"
      subtitle="Where the team's time actually went. Uses logged hours where they exist and the plan where they don't."
      actions={
        <Button onClick={exportCsv} disabled={stats.inRange.length === 0}>
          <Download size={15} /> Export CSV
        </Button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <RangeFilter state={state} onChange={setState} range={range} />
        <Segmented
          label="Kind of work"
          value={scope}
          onChange={setScope}
          options={[
            { value: "all", label: "All work" },
            { value: "customer", label: "Customer" },
            { value: "internal", label: "Internal" },
          ]}
        />
      </div>

      {entries.length === 0 ? (
        <Card>
          <EmptyState title="Nothing to report yet">
            Once time is scheduled on the <Link href="/" className="underline">schedule</Link>, this page shows where
            it went: by project, by person and over time.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label={scope === "all" ? "Hours worked" : scope === "customer" ? "Customer hours" : "Internal hours"}
              value={fmtHours(stats.work)}
              sub={`${plural(stats.projectRows.length, "project")} · ${plural(stats.persons.size ? personRows.filter((r) => r.work > 0).length : 0, "person", "people")} · ${plural(weeks, "week")}`}
            />
            <StatTile
              label={scope === "all" ? "Utilisation" : "Share of available time"}
              value={totalAvailable > 0 ? fmtPct(stats.work / totalAvailable) : "–"}
              sub={`of ${fmtHours(totalAvailable)} available${totalLeave > 0 ? `, after ${fmtHours(totalLeave)} time off` : ""}`}
            />
            <StatTile
              label="On customer work"
              value={allWork > 0 ? fmtPct(stats.customer / allWork) : "–"}
              sub={`${fmtHours(stats.customer)} customer · ${fmtHours(stats.internal)} internal`}
            />
            <StatTile
              label="Logged against plan"
              value={stats.accuracy.planned > 0 ? fmtSigned((variance / stats.accuracy.planned) * 100, "%") : "–"}
              sub={
                stats.accuracy.coverage === 0
                  ? "No actual hours logged in this period"
                  : `${fmtSigned(variance, "h")} vs plan, where hours were logged (${fmtPct(stats.accuracy.coverage)} of entries)`
              }
            />
          </div>

          <div className="mt-4">
            <WeeklyChart
              title="Where the time went"
              subtitle={`Hours by project, ${rangeText(range)}.`}
              buckets={bucketize(range.from, range.to)}
              series={series}
              value={valueAt}
              thisWeek={thisWeek}
            />
          </div>

          <Card className="mt-4 overflow-x-auto">
            <h3 className="px-4 pt-3.5 pb-2 font-semibold">By project</h3>
            {stats.projectRows.length === 0 ? (
              <EmptyState title="No hours in this period">
                {earliest && earliest >= thisWeek
                  ? "Everything on the schedule is still ahead. Switch the range to “Next 13 weeks” to see what's planned; history builds up here as weeks go by."
                  : "Try a longer range or a different kind of work."}
              </EmptyState>
            ) : (
              <table className="w-full min-w-[760px] text-left">
                <thead className="text-[13px] text-ink-2">
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3 pl-4 font-medium">Project</th>
                    <th className="px-3 py-2 text-right font-medium">People</th>
                    <th className="px-3 py-2 text-right font-medium">Hours</th>
                    <th className="px-3 py-2 text-right font-medium">Share</th>
                    <th className="px-3 py-2 text-right font-medium">Per week</th>
                    <th className="py-2 pr-4 pl-3 text-right font-medium">Logged vs plan</th>
                  </tr>
                </thead>
                <tbody className="table-rows">
                  {stats.projectRows.map((row) => {
                    const project = projectsById.get(row.id);
                    if (!project) return null;
                    const acc = row.accuracy;
                    const delta = acc ? acc.logged - acc.planned : 0;
                    return (
                      <tr key={row.id}>
                        <td className="py-2 pr-3 pl-4">
                          <Link href={`/projects/${row.id}`} className="group flex items-center gap-2.5">
                            <Dot color={project.color} />
                            <span className="min-w-0">
                              <span className="block truncate font-medium group-hover:underline">{project.name}</span>
                              <span className="block truncate text-[13px] text-ink-2">{project.client}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="tnum px-3 py-2 text-right">{row.people.size}</td>
                        <td className="px-3 py-2">
                          <BarCell value={row.hours} max={maxProjectHours} />
                        </td>
                        <td className="tnum px-3 py-2 text-right">{fmtPct(stats.work > 0 ? row.hours / stats.work : 0)}</td>
                        <td className="tnum px-3 py-2 text-right text-ink-2">{fmtHours(row.hours / weeks)}</td>
                        <td
                          className="tnum py-2 pr-4 pl-3 text-right"
                          title={
                            acc && acc.planned > 0
                              ? `${fmtHours(acc.logged)} logged where ${fmtHours(acc.planned)} was planned`
                              : "No actual hours logged"
                          }
                        >
                          {acc && acc.planned > 0 ? (
                            <>
                              {fmtSigned((delta / acc.planned) * 100, "%")}{" "}
                              <span className="text-ink-2">({fmtSigned(delta, "h")})</span>
                            </>
                          ) : (
                            <span className="text-ink-3">–</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          <Card className="mt-4 overflow-x-auto">
            <h3 className="px-4 pt-3.5 font-semibold">By person</h3>
            <p className="px-4 pb-2 text-[13px] text-ink-2">
              The split bar shows how each person&rsquo;s hours divide across projects, in the project colours above.
            </p>
            {personRows.length === 0 ? (
              <EmptyState title="No one had time scheduled in this period" />
            ) : (
              <table className="w-full min-w-[760px] text-left">
                <thead className="text-[13px] text-ink-2">
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3 pl-4 font-medium">Person</th>
                    <th className="px-3 py-2 text-right font-medium">Hours</th>
                    <th className="px-3 py-2 text-right font-medium">Available</th>
                    <th className="px-3 py-2 font-medium">Utilisation</th>
                    <th className="px-3 py-2 font-medium">Split across projects</th>
                    <th className="py-2 pr-4 pl-3 text-right font-medium">Customer</th>
                  </tr>
                </thead>
                <tbody className="table-rows">
                  {personRows.map((row) => {
                    const ratio = row.available > 0 ? row.work / row.available : 0;
                    const over = ratio > 1.0001;
                    const segments: MixSegment[] = [...row.byProject.entries()]
                      .sort((a, b) => b[1] - a[1])
                      .flatMap(([id, value]) => {
                        const project = projectsById.get(id);
                        return project ? [{ key: id, color: project.color, value, label: project.name }] : [];
                      });
                    return (
                      <tr key={row.id}>
                        <td className="py-2 pr-3 pl-4">
                          <Link href={`/people/${row.id}`} className="group flex items-center gap-2.5">
                            <Avatar name={row.person.name} size={26} />
                            <span className="truncate font-medium group-hover:underline">{row.person.name}</span>
                          </Link>
                        </td>
                        <td className="tnum px-3 py-2 text-right">{fmtHours(row.work)}</td>
                        <td className="tnum px-3 py-2 text-right text-ink-2">{fmtHours(row.available)}</td>
                        <td className="px-3 py-2">
                          <div className="flex w-36 items-center gap-2.5">
                            <Meter value={ratio} tone={over ? "critical" : "accent"} className="flex-1" />
                            <span className={`tnum w-10 text-right ${over ? "font-semibold text-critical-ink" : ""}`}>
                              {row.available > 0 ? fmtPct(ratio) : "–"}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="w-44">
                            <MixBar
                              segments={segments}
                              total={row.work}
                              title={segments.map((s) => `${s.label}: ${fmtHours(s.value)} (${fmtPct(s.value / row.work)})`).join("\n")}
                            />
                          </div>
                        </td>
                        <td className="tnum py-2 pr-4 pl-3 text-right">
                          {row.work > 0 ? fmtPct(row.customer / row.work) : <span className="text-ink-3">–</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </Page>
  );
}
