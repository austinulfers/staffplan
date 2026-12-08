"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { initials } from "@/lib/format";
import type { ColorKey } from "@/lib/types";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const colorVar = (color: ColorKey) => `var(--c-${color})`;

/* ------------------------------------------------------------------ buttons */

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
};

export function Button({ variant = "secondary", size = "md", className, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-[13px]" : "h-[34px] px-3.5 text-sm",
        variant === "primary" && "bg-ink text-surface hover:opacity-90",
        variant === "secondary" && "border border-line-2 bg-surface text-ink hover:bg-raised",
        variant === "ghost" && "text-ink-2 hover:bg-ink/5 hover:text-ink",
        variant === "danger" && "bg-critical text-white hover:opacity-90",
        className,
      )}
      {...props}
    />
  );
}

export function IconButton({
  label,
  className,
  type = "button",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-ink/7 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: React.ReactNode; title?: string }[];
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-[34px] shrink-0 rounded-lg bg-ink/6 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors",
            o.value === value ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ small pieces */

export function Dot({ color, className }: { color: ColorKey; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("inline-block size-2.5 shrink-0 rounded-[3px]", className)}
      style={{ background: colorVar(color) }}
    />
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink/8 font-semibold text-ink-2"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

export function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "accent" | "critical" | "good" }) {
  return (
    <span
      className={cx(
        "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap",
        tone === "neutral" && "bg-ink/7 text-ink-2",
        tone === "accent" && "bg-accent/12 text-accent-ink",
        tone === "critical" && "bg-critical/12 text-critical-ink",
        tone === "good" && "bg-good/12 text-good-ink",
      )}
    >
      {children}
    </span>
  );
}

/** A ratio against a limit. The track is a lighter step of the fill so the state reads across the whole bar. */
export function Meter({ value, tone = "accent", className }: { value: number; tone?: "accent" | "critical" | "neutral"; className?: string }) {
  const fill = tone === "critical" ? "var(--critical)" : tone === "neutral" ? "var(--ink-3)" : "var(--accent)";
  return (
    <span
      className={cx("block h-1.5 overflow-hidden rounded-full", className)}
      style={{ background: `color-mix(in srgb, ${fill} 18%, var(--surface))` }}
    >
      <span
        className="block h-full rounded-full"
        style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: fill }}
      />
    </span>
  );
}

export interface MixSegment {
  key: string | number;
  color: ColorKey;
  value: number;
  label: string;
}

/**
 * One whole split into parts, read beside its figures: a thin bar with no text.
 * `total` is what a full bar means (e.g. a week's capacity); parts beyond it squeeze to fit.
 */
export function MixBar({ segments, total, height = 6, title }: { segments: MixSegment[]; total: number; height?: number; title?: string }) {
  const used = segments.reduce((s, x) => s + x.value, 0);
  const scale = Math.max(total, used, 0.0001);
  return (
    <span
      title={title}
      className="flex w-full gap-0.5 overflow-hidden rounded-full"
      style={{ height, background: "color-mix(in srgb, var(--ink) 7%, transparent)" }}
    >
      {segments
        .filter((s) => s.value > 0)
        .map((s) => (
          <span
            key={s.key}
            className="h-full rounded-full"
            style={{ width: `${(s.value / scale) * 100}%`, background: colorVar(s.color) }}
          />
        ))}
    </span>
  );
}

export function StatTile({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "critical" | "good" }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface px-4 py-3.5">
      <div className="truncate text-[13px] text-ink-2">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight">{value}</div>
      {sub != null && (
        <div
          className={cx(
            "mt-0.5 text-[13px] leading-snug text-pretty",
            tone === "critical" ? "text-critical-ink" : tone === "good" ? "text-good-ink" : "text-ink-2",
          )}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cx("rounded-xl border border-line bg-surface", className)}>{children}</section>;
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="text-base font-semibold">{title}</div>
      {children && <div className="mt-1.5 max-w-md text-ink-2">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ form fields */

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx("block min-w-0", className)}>
      <span className="mb-1 block text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-2">{hint}</span>}
    </label>
  );
}

/* ------------------------------------------------------------------ dialog */

export function Dialog({
  title,
  onClose,
  children,
  width = 480,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // showModal() focuses the first focusable element, which is the close button. Start in the
    // form instead. (React's autoFocus runs before the dialog is open, so it can't do this.)
    const target =
      dialog.querySelector<HTMLElement>("[data-autofocus]") ??
      dialog.querySelector<HTMLElement>("input, select, textarea");
    target?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal fade-in"
      style={{ "--modal-width": `${width}px` } as React.CSSProperties}
      onClose={onClose}
      onMouseDown={(e) => {
        // A press on the backdrop lands on the <dialog> element itself.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[calc(100vh-48px)] flex-col">
        <header className="flex items-center justify-between gap-4 px-5 pt-4 pb-1">
          <h2 className="text-base font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function DialogBody({ children }: { children: React.ReactNode }) {
  return <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-3">{children}</div>;
}

export function DialogFooter({ children }: { children: React.ReactNode }) {
  return <footer className="flex items-center justify-end gap-2 px-5 pt-2 pb-4">{children}</footer>;
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose} width={420}>
      <DialogBody>
        <div className="text-ink-2">{children}</div>
      </DialogBody>
      <DialogFooter>
        {/* Destructive confirmations start on Cancel, so a stray Enter does no harm. */}
        <Button onClick={onClose} data-autofocus={danger ? "" : undefined}>
          Cancel
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          data-autofocus={danger ? undefined : ""}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ popover */

export interface Anchor {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Remembers where the trigger was when it was pressed; the popover hangs off that rectangle. */
export function usePopover() {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return {
    anchor,
    isOpen: anchor != null,
    open: (el: Element) => {
      const r = el.getBoundingClientRect();
      setAnchor({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
    },
    close: () => setAnchor(null),
  };
}

export function Popover({
  anchor,
  onClose,
  children,
  width = 280,
  align = "start",
}: {
  anchor: Anchor | null;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
  align?: "start" | "end";
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: MouseEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onScroll = (e: Event) => {
      if (panel.current && !panel.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);

  if (!anchor) return null;

  const spaceBelow = window.innerHeight - anchor.bottom;
  const openUp = spaceBelow < 300 && anchor.top > spaceBelow;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, align === "end" ? anchor.right - width : anchor.left));

  return createPortal(
    <div
      ref={panel}
      className="fade-in fixed z-50 overflow-hidden rounded-xl bg-surface text-ink shadow-pop"
      style={{
        left,
        width,
        ...(openUp ? { bottom: window.innerHeight - anchor.top + 4 } : { top: anchor.bottom + 4 }),
        maxHeight: Math.max(160, (openUp ? anchor.top : spaceBelow) - 16),
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
