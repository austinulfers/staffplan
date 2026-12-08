"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Page } from "@/components/app-shell";
import { ProjectDialog } from "@/components/forms";
import { Badge, Button, Card, Dot, EmptyState, IconButton, Meter, Segmented } from "@/components/ui";
import { fmtHours, fmtPct } from "@/lib/format";
import { emptyTally, tallyBy } from "@/lib/report";
import { hoursOf } from "@/lib/stats";
import { useStore } from "@/lib/store";
import { KIND_LABEL, type Project, type ProjectKind } from "@/lib/types";
import { addDays, fmtDay, fmtDayYear, yearOf } from "@/lib/weeks";

type Filter = "current" | "done" | "archived" | "all";

const KIND_ORDER: Record<ProjectKind, number> = { customer: 0, internal: 1, leave: 2 };

export function StatusBadge({ project }: { project: Project }) {
  if (project.archived) return <Badge>Archived</Badge>;
  if (project.status === "pipeline") return <Badge tone="accent">Pipeline</Badge>;
  if (project.status === "done") return <Badge>Done</Badge>;
  return <Badge tone="good">Active</Badge>;
}

export function spanText(first: string | null, last: string | null): string {
  if (!first || !last) return "–";
  const end = addDays(last, 4);
  return yearOf(first) === yearOf(end) ? `${fmtDay(first)} – ${fmtDayYear(end)}` : `${fmtDayYear(first)} – ${fmtDayYear(end)}`;
}

export function ProjectsView() {
  const store = useStore();
  const [filter, setFilter] = useState<Filter>("current");
  const [dialog, setDialog] = useState<{ project?: Project } | null>(null);

  const { entries, thisWeek } = store;
  const tallies = useMemo(() => tallyBy(entries, (e) => e.projectId, thisWeek), [entries, thisWeek]);
  const teams = useMemo(() => {
    const out = new Map<number, Set<number>>();
    for (const e of entries) {
      if (hoursOf(e) <= 0) continue;
      const team = out.get(e.projectId);
      if (team) team.add(e.personId);
      else out.set(e.projectId, new Set([e.personId]));
    }
    return out;
  }, [entries]);

  const counts: Record<Filter, number> = {
    current: store.projects.filter((p) => !p.archived && p.status !== "done").length,
    done: store.projects.filter((p) => !p.archived && p.status === "done").length,
    archived: store.projects.filter((p) => p.archived).length,
    all: store.projects.length,
  };

  const rows = store.projects
    .filter((p) =>
      filter === "all"
        ? true
        : filter === "archived"
          ? p.archived
          : filter === "done"
            ? !p.archived && p.status === "done"
            : !p.archived && p.status !== "done",
    )
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));

  return (
    <Page
      title="Projects"
      subtitle="Every engagement the team spends time on, with what it has taken so far and what is still scheduled."
      actions={
        <Button variant="primary" onClick={() => setDialog({})}>
          <Plus size={15} /> Add project
        </Button>
      }
    >
      <div className="mb-3">
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "current", label: `Current ${counts.current}` },
            { value: "done", label: `Done ${counts.done}` },
            { value: "archived", label: `Archived ${counts.archived}` },
            { value: "all", label: `All ${counts.all}` },
          ]}
        />
      </div>

      <Card className="overflow-x-auto">
        {rows.length === 0 ? (
          <EmptyState
            title={store.projects.length === 0 ? "No projects yet" : "Nothing here"}
            action={
              store.projects.length === 0 ? (
                <Button variant="primary" onClick={() => setDialog({})}>
                  <Plus size={15} /> Add project
                </Button>
              ) : undefined
            }
          >
            {store.projects.length === 0
              ? "Add the customer engagements and internal work your team's time goes to."
              : "No projects match this filter."}
          </EmptyState>
        ) : (
          <table className="w-full min-w-[820px] text-left">
            <thead className="text-[13px] text-ink-2">
              <tr className="border-b border-line">
                <th className="py-2.5 pr-3 pl-4 font-medium">Project</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">People</th>
                <th className="px-3 py-2.5 text-right font-medium">Hours to date</th>
                <th className="px-3 py-2.5 text-right font-medium">Scheduled</th>
                <th className="px-3 py-2.5 font-medium">Budget</th>
                <th className="px-3 py-2.5 font-medium">Active</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="table-rows">
              {rows.map((p) => {
                const t = tallies.get(p.id) ?? emptyTally();
                const forecast = t.toDate + t.ahead;
                const overBudget = p.budgetHours != null && forecast > p.budgetHours;
                return (
                  <tr key={p.id} className="hover:bg-raised">
                    <td className="py-2.5 pr-3 pl-4">
                      <Link href={`/projects/${p.id}`} className="group flex items-center gap-2.5">
                        <Dot color={p.color} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium group-hover:underline">{p.name}</span>
                          <span className="block truncate text-[13px] text-ink-2">
                            {p.client || (p.kind === "leave" ? "Reduces available hours" : KIND_LABEL[p.kind])}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge project={p} />
                    </td>
                    <td className="tnum px-3 py-2.5 text-right">{teams.get(p.id)?.size ?? 0}</td>
                    <td className="tnum px-3 py-2.5 text-right">{fmtHours(t.toDate)}</td>
                    <td className="tnum px-3 py-2.5 text-right text-ink-2">{t.ahead > 0 ? fmtHours(t.ahead) : "–"}</td>
                    <td className="px-3 py-2.5">
                      {p.budgetHours != null && p.budgetHours > 0 ? (
                        <div
                          className="w-36"
                          title={`${fmtHours(t.toDate)} used of ${fmtHours(p.budgetHours)}. With what is scheduled: ${fmtHours(forecast)} (${fmtPct(forecast / p.budgetHours)}).`}
                        >
                          <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
                            <span className="tnum">{fmtPct(t.toDate / p.budgetHours)}</span>
                            <span className={overBudget ? "text-critical-ink" : "text-ink-2"}>
                              {overBudget ? `heading for ${fmtPct(forecast / p.budgetHours)}` : `of ${fmtHours(p.budgetHours)}`}
                            </span>
                          </div>
                          <Meter value={t.toDate / p.budgetHours} tone={overBudget ? "critical" : "accent"} />
                        </div>
                      ) : (
                        <span className="text-ink-3">–</span>
                      )}
                    </td>
                    <td className="tnum px-3 py-2.5 text-[13px] whitespace-nowrap text-ink-2">{spanText(t.first, t.last)}</td>
                    <td className="pr-2">
                      <IconButton label={`Edit ${p.name}`} onClick={() => setDialog({ project: p })}>
                        <Pencil size={14} />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {dialog && <ProjectDialog project={dialog.project} onClose={() => setDialog(null)} />}
    </Page>
  );
}
