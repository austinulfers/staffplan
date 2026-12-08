"use client";

import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { fmtHours, fmtNum } from "@/lib/format";
import { RANGE_LABEL, resolveRange, type RangePreset } from "@/lib/report";
import { niceScale, type Bucket } from "@/lib/stats";
import type { ColorKey } from "@/lib/types";
import { addDays, fmtDay, fmtDayYear, isDateString, mondayOf, yearOf, type WeekKey } from "@/lib/weeks";
import { Button, Card, Popover, Segmented, colorVar, cx, usePopover } from "./ui";

export interface ChartSeries {
  key: string | number;
  label: string;
  color: ColorKey;
}

const PLOT_HEIGHT = 208;
const AXIS_BAND = 24;
const GUTTER = 44;

const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function labelStride(count: number): number {
  if (count <= 9) return 1;
  if (count <= 18) return 2;
  if (count <= 27) return 3;
  return 4;
}

/**
 * Hours over time, stacked by series: one thin column per week (or month, for long ranges).
 * Weeks that haven't happened yet are drawn faded, since they are only a plan.
 */
export function WeeklyChart({
  title,
  subtitle,
  buckets,
  series,
  value,
  thisWeek,
  capacity,
}: {
  title: string;
  subtitle?: string;
  buckets: Bucket[];
  series: ChartSeries[];
  value: (seriesKey: string | number, week: WeekKey) => number;
  thisWeek: WeekKey;
  /** Optional reference level per week, e.g. a person's available hours. */
  capacity?: (week: WeekKey) => number;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [hover, setHover] = useState<number | null>(null);

  const data = buckets.map((b) => series.map((s) => b.weeks.reduce((sum, w) => sum + value(s.key, w), 0)));
  const totals = data.map((row) => row.reduce((a, b) => a + b, 0));
  const caps = capacity ? buckets.map((b) => b.weeks.reduce((sum, w) => sum + capacity(w), 0)) : null;
  const scale = niceScale(Math.max(...totals, ...(caps ?? []), 0));
  const future = buckets.map((b) => b.weeks[0] >= thisWeek);
  const anyFuture = future.some(Boolean);
  const anyPast = future.some((f) => !f);
  const stride = labelStride(buckets.length);
  const shown = series.filter((_, si) => data.some((row) => row[si] > 0));
  const monthly = buckets.some((b) => b.weeks.length > 1);

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{title}</h3>
          {subtitle && <p className="text-[13px] text-ink-2">{subtitle}</p>}
        </div>
        <Segmented
          label="Show as"
          value={view}
          onChange={setView}
          options={[
            { value: "chart", label: "Chart" },
            { value: "table", label: "Table" },
          ]}
        />
      </div>

      {(shown.length >= 2 || caps || (anyFuture && anyPast)) && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
          {shown.length >= 2 &&
            shown.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px]" style={{ background: colorVar(s.color) }} />
                {s.label}
              </li>
            ))}
          {caps && (
            <li className="flex items-center gap-1.5">
              <span className="h-px w-3.5 bg-ink-2" />
              Available hours
            </li>
          )}
          {anyFuture && anyPast && view === "chart" && (
            <li className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-ink-2 opacity-45" />
              Faded: scheduled, not yet worked
            </li>
          )}
        </ul>
      )}

      {totals.every((t) => t === 0) ? (
        <div className="flex items-center justify-center text-ink-2" style={{ height: PLOT_HEIGHT + AXIS_BAND }}>
          No hours in this period.
        </div>
      ) : view === "table" ? (
        <div className="overflow-auto rounded-lg border border-line" style={{ maxHeight: PLOT_HEIGHT + AXIS_BAND + 60 }}>
          <table className="tnum w-full min-w-max text-[13px]">
            <thead className="sticky top-0 bg-raised text-left text-ink-2">
              <tr>
                <th className="px-3 py-1.5 font-medium">{monthly ? "Month" : "Week of"}</th>
                {shown.map((s) => (
                  <th key={s.key} className="px-3 py-1.5 text-right font-medium">
                    {s.label}
                  </th>
                ))}
                {shown.length > 1 && <th className="px-3 py-1.5 text-right font-medium">Total</th>}
                {caps && <th className="px-3 py-1.5 text-right font-medium">Available</th>}
              </tr>
            </thead>
            <tbody className="table-rows">
              {buckets.map((b, bi) => (
                <tr key={b.key}>
                  <td className="px-3 py-1.5 whitespace-nowrap">{monthly ? b.title : fmtDayYear(b.weeks[0])}</td>
                  {series.map((s, si) =>
                    shown.includes(s) ? (
                      <td key={s.key} className="px-3 py-1.5 text-right">
                        {data[bi][si] ? fmtNum(data[bi][si]) : ""}
                      </td>
                    ) : null,
                  )}
                  {shown.length > 1 && <td className="px-3 py-1.5 text-right font-medium">{fmtNum(totals[bi])}</td>}
                  {caps && <td className="px-3 py-1.5 text-right text-ink-2">{fmtNum(caps[bi])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className="relative"
          style={{ height: PLOT_HEIGHT + AXIS_BAND }}
          role="img"
          aria-label={`${title}. Switch to the table view for the values.`}
          onMouseLeave={() => setHover(null)}
        >
          {scale.ticks.map((t) => (
            <div key={t} className="absolute inset-x-0" style={{ bottom: AXIS_BAND + (t / scale.max) * PLOT_HEIGHT }}>
              <span
                className="tnum absolute left-0 -translate-y-1/2 text-right text-[11px] text-ink-2"
                style={{ width: GUTTER - 8 }}
              >
                {wholeNumber.format(t)}
              </span>
              <span
                className="absolute right-0 h-px"
                style={{ left: GUTTER, background: t === 0 ? "var(--line-2)" : "var(--line)" }}
              />
            </div>
          ))}

          <div className="absolute inset-y-0 right-0 flex" style={{ left: GUTTER }}>
            {buckets.map((b, bi) => {
              let top = -1;
              data[bi].forEach((v, si) => {
                if (v > 0) top = si;
              });
              return (
                <div
                  key={b.key}
                  className={cx("relative min-w-0 flex-1", hover === bi && "bg-ink/4")}
                  onMouseEnter={() => setHover(bi)}
                >
                  <div
                    className="absolute inset-x-0 flex flex-col-reverse items-center gap-0.5"
                    style={{ bottom: AXIS_BAND, height: PLOT_HEIGHT, opacity: future[bi] ? 0.45 : 1 }}
                  >
                    {series.map((s, si) => {
                      const v = data[bi][si];
                      if (v <= 0) return null;
                      const px = (v / scale.max) * PLOT_HEIGHT;
                      return (
                        <span
                          key={s.key}
                          className="shrink-0"
                          style={{
                            // The 2px gap between segments comes out of the segment, so stacks stay true to scale.
                            height: Math.max(1, px - (px > 5 ? 2 : 0)),
                            width: "min(24px, 70%)",
                            background: colorVar(s.color),
                            borderRadius: si === top ? "4px 4px 0 0" : 0,
                          }}
                        />
                      );
                    })}
                  </div>
                  {caps && caps[bi] > 0 && (
                    <span
                      className="absolute inset-x-0 h-px bg-ink-2"
                      style={{ bottom: AXIS_BAND + (caps[bi] / scale.max) * PLOT_HEIGHT }}
                    />
                  )}
                  {bi % stride === 0 && (
                    <span className="tnum absolute bottom-0 left-1/2 -translate-x-1/2 text-[11px] whitespace-nowrap text-ink-2">
                      {b.label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {hover != null && (
            <div
              className="pointer-events-none absolute top-1 z-10 min-w-40 rounded-lg bg-surface px-3 py-2 text-[13px] shadow-pop"
              style={{
                left: `calc(${GUTTER}px + (100% - ${GUTTER}px) * ${(hover + 0.5) / buckets.length})`,
                transform: hover / buckets.length > 0.55 ? "translateX(calc(-100% - 14px))" : "translateX(14px)",
              }}
            >
              <div className="text-ink-2">
                {buckets[hover].title}
                {future[hover] ? " · scheduled" : ""}
              </div>
              <div className="mt-0.5 font-semibold">{fmtHours(totals[hover])}</div>
              {shown.length >= 2 && (
                <ul className="mt-1.5 space-y-0.5">
                  {series.map((s, si) =>
                    data[hover][si] > 0 ? (
                      <li key={s.key} className="flex items-center gap-2">
                        <span className="h-[3px] w-2.5 rounded-full" style={{ background: colorVar(s.color) }} />
                        <span className="tnum font-medium">{fmtHours(data[hover][si])}</span>
                        <span className="text-ink-2">{s.label}</span>
                      </li>
                    ) : null,
                  )}
                </ul>
              )}
              {caps && <div className="mt-1.5 text-ink-2">{fmtHours(caps[hover])} available</div>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** A number with a thin bar showing its share of the largest value in the column. One hue: this is magnitude, not identity. */
export function BarCell({ value, max, text }: { value: number; max: number; text?: string }) {
  return (
    <div className="flex items-center justify-end gap-2.5">
      <span className="hidden h-1.5 w-24 sm:block">
        <span
          className="block h-full rounded-full bg-accent"
          style={{ width: `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%` }}
        />
      </span>
      <span className="tnum w-14 text-right">{text ?? fmtHours(value)}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ date range */

export interface RangeState {
  preset: RangePreset;
  /** Only used by the custom preset. Any dates; they snap to whole weeks. */
  customFrom: string;
  customTo: string;
}

export function useRange(initial: Exclude<RangePreset, "custom">, thisWeek: WeekKey, earliest: WeekKey | null) {
  const fallback = resolveRange(initial, thisWeek, earliest);
  const [state, setState] = useState<RangeState>({ preset: initial, customFrom: fallback.from, customTo: addDays(fallback.to, 4) });
  const customOk = isDateString(state.customFrom) && isDateString(state.customTo) && state.customTo >= state.customFrom;
  const range =
    state.preset === "custom"
      ? customOk
        ? { from: mondayOf(state.customFrom), to: mondayOf(state.customTo) }
        : fallback
      : resolveRange(state.preset, thisWeek, earliest);
  return { state, setState, range };
}

export function rangeText(range: { from: WeekKey; to: WeekKey }): string {
  const end = addDays(range.to, 4);
  return yearOf(range.from) === yearOf(end)
    ? `${fmtDay(range.from)} – ${fmtDayYear(end)}`
    : `${fmtDayYear(range.from)} – ${fmtDayYear(end)}`;
}

const PRESETS: Exclude<RangePreset, "custom">[] = ["4w", "13w", "26w", "ytd", "all", "next13w"];

export function RangeFilter({
  state,
  onChange,
  range,
}: {
  state: RangeState;
  onChange: (next: RangeState) => void;
  range: { from: WeekKey; to: WeekKey };
}) {
  const popover = usePopover();
  return (
    <>
      <Button onClick={(e) => popover.open(e.currentTarget)} aria-haspopup="dialog" aria-expanded={popover.isOpen}>
        <CalendarDays size={15} className="text-ink-2" />
        {RANGE_LABEL[state.preset]}
        <span className="tnum font-normal text-ink-2">{rangeText(range)}</span>
        <ChevronDown size={14} className="text-ink-2" />
      </Button>
      <Popover anchor={popover.anchor} onClose={popover.close} width={264}>
        <ul className="p-1">
          {PRESETS.map((p) => (
            <li key={p}>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-ink/5"
                onClick={() => {
                  onChange({ ...state, preset: p });
                  popover.close();
                }}
              >
                {RANGE_LABEL[p]}
                {state.preset === p && <Check size={16} strokeWidth={2.75} />}
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-line p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[13px]">
            <span>Custom range</span>
            {state.preset === "custom" && <Check size={16} strokeWidth={2.75} />}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From"
              className="control h-8! px-1.5! text-[13px]"
              value={state.customFrom}
              onChange={(e) => onChange({ ...state, preset: "custom", customFrom: e.target.value })}
            />
            <span className="text-ink-2">–</span>
            <input
              type="date"
              aria-label="To"
              className="control h-8! px-1.5! text-[13px]"
              value={state.customTo}
              onChange={(e) => onChange({ ...state, preset: "custom", customTo: e.target.value })}
            />
          </div>
          <p className="mt-1.5 text-xs text-ink-2">Snaps to whole weeks. A range that runs into the future includes what is scheduled.</p>
        </div>
      </Popover>
    </>
  );
}
