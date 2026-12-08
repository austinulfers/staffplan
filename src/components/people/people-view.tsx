"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Page } from "@/components/app-shell";
import { PersonDialog } from "@/components/forms";
import { Avatar, Badge, Button, Card, Dot, EmptyState, IconButton, Meter } from "@/components/ui";
import { fmtHours, fmtNum, fmtPct } from "@/lib/format";
import { hoursOf } from "@/lib/stats";
import { useStore } from "@/lib/store";
import type { Person, Project } from "@/lib/types";
import { addWeeks } from "@/lib/weeks";

interface Load {
  work: number;
  leave: number;
}

const LOOKAHEAD = 4;

function LoadCell({ load, capacity }: { load: Load; capacity: number }) {
  const available = Math.max(0, capacity - load.leave);
  if (available === 0) return <span className="text-[13px] text-ink-2">Off</span>;
  const ratio = load.work / available;
  const over = ratio > 1.0001;
  const free = available - load.work;
  return (
    <div className="w-40" title={`${fmtHours(load.work)} of ${fmtHours(available)} available`}>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
        <span className="tnum">{fmtPct(ratio)}</span>
        <span className={over ? "text-critical-ink" : "text-ink-2"}>
          {over ? `${fmtHours(-free)} over` : free > 0.05 ? `${fmtHours(free)} free` : "full"}
        </span>
      </div>
      <Meter value={ratio} tone={over ? "critical" : "accent"} />
    </div>
  );
}

export function PeopleView() {
  const store = useStore();
  const [dialog, setDialog] = useState<{ person?: Person } | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const { entries, thisWeek, projectsById } = store;
  const loads = useMemo(() => {
    const until = addWeeks(thisWeek, LOOKAHEAD - 1);
    const now = new Map<number, Load>();
    const ahead = new Map<number, Load>();
    const current = new Map<number, Map<number, number>>();
    const bump = (map: Map<number, Load>, personId: number, leave: boolean, h: number) => {
      let load = map.get(personId);
      if (!load) map.set(personId, (load = { work: 0, leave: 0 }));
      if (leave) load.leave += h;
      else load.work += h;
    };
    for (const e of entries) {
      if (e.week < thisWeek || e.week > until) continue;
      const project = projectsById.get(e.projectId);
      const h = hoursOf(e);
      if (!project || h <= 0) continue;
      const leave = project.kind === "leave";
      bump(ahead, e.personId, leave, h);
      if (e.week === thisWeek) bump(now, e.personId, leave, h);
      if (!leave) {
        let mine = current.get(e.personId);
        if (!mine) current.set(e.personId, (mine = new Map()));
        mine.set(project.id, (mine.get(project.id) ?? 0) + h);
      }
    }
    return { now, ahead, current };
  }, [entries, thisWeek, projectsById]);

  const archivedCount = store.people.filter((p) => p.archived).length;
  const rows = store.people.filter((p) => showArchived || !p.archived);
  const none: Load = { work: 0, leave: 0 };

  return (
    <Page
      title="People"
      subtitle="Who is on the team, how full their week is, and who has room to take something on."
      actions={
        <>
          {archivedCount > 0 && (
            <label className="flex items-center gap-1.5 text-[13px] text-ink-2 select-none">
              <input
                type="checkbox"
                className="size-3.5 accent-(--ink)"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              Show archived ({archivedCount})
            </label>
          )}
          <Button variant="primary" onClick={() => setDialog({})}>
            <Plus size={15} /> Add person
          </Button>
        </>
      }
    >
      <Card className="overflow-x-auto">
        {rows.length === 0 ? (
          <EmptyState
            title="No one on the team yet"
            action={
              <Button variant="primary" onClick={() => setDialog({})}>
                <Plus size={15} /> Add person
              </Button>
            }
          >
            Add the people whose time you plan. All you need is a name and how many hours a week they work.
          </EmptyState>
        ) : (
          <table className="w-full min-w-[820px] text-left">
            <thead className="text-[13px] text-ink-2">
              <tr className="border-b border-line">
                <th className="py-2.5 pr-3 pl-4 font-medium">Person</th>
                <th className="px-3 py-2.5 text-right font-medium">Hours / week</th>
                <th className="px-3 py-2.5 font-medium">This week</th>
                <th className="px-3 py-2.5 font-medium">Next {LOOKAHEAD} weeks</th>
                <th className="px-3 py-2.5 font-medium">Working on</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="table-rows">
              {rows.map((p) => {
                const projects = [...(loads.current.get(p.id) ?? [])]
                  .sort((a, b) => b[1] - a[1])
                  .map(([id]) => projectsById.get(id))
                  .filter((x): x is Project => !!x);
                return (
                  <tr key={p.id} className="hover:bg-raised">
                    <td className="py-2.5 pr-3 pl-4">
                      <Link href={`/people/${p.id}`} className="group flex items-center gap-2.5">
                        <Avatar name={p.name} size={30} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium group-hover:underline">{p.name}</span>
                            {p.archived && <Badge>Archived</Badge>}
                          </span>
                          <span className="block truncate text-[13px] text-ink-2">{p.role || "—"}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="tnum px-3 py-2.5 text-right">{fmtNum(p.capacity)}</td>
                    <td className="px-3 py-2.5">
                      <LoadCell load={loads.now.get(p.id) ?? none} capacity={p.capacity} />
                    </td>
                    <td className="px-3 py-2.5">
                      <LoadCell load={loads.ahead.get(p.id) ?? none} capacity={p.capacity * LOOKAHEAD} />
                    </td>
                    <td className="px-3 py-2.5">
                      {projects.length === 0 ? (
                        <span className="text-[13px] text-ink-3">Nothing scheduled</span>
                      ) : (
                        <ul className="flex max-w-xs flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
                          {projects.slice(0, 4).map((proj) => (
                            <li key={proj.id} className="flex items-center gap-1.5">
                              <Dot color={proj.color} className="size-2!" />
                              <span className="max-w-36 truncate">{proj.name}</span>
                            </li>
                          ))}
                          {projects.length > 4 && <li className="text-ink-2">+{projects.length - 4}</li>}
                        </ul>
                      )}
                    </td>
                    <td className="pr-2">
                      <IconButton label={`Edit ${p.name}`} onClick={() => setDialog({ person: p })}>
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

      {dialog && <PersonDialog person={dialog.person} onClose={() => setDialog(null)} />}
    </Page>
  );
}
