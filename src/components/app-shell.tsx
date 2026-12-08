"use client";

import { BarChart3, CalendarRange, Check, FolderKanban, Loader2, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { Button, ConfirmDialog, IconButton, cx } from "./ui";

const NAV = [
  { href: "/", label: "Schedule", icon: CalendarRange },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/people", label: "People", icon: Users },
  { href: "/insights", label: "Insights", icon: BarChart3 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const store = useStore();
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-6 border-b border-line bg-surface px-5">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="grid size-6 grid-cols-2 gap-0.5 rounded-md bg-ink p-1" aria-hidden>
            <span className="rounded-[2px] bg-surface" />
            <span className="rounded-[2px] bg-surface/40" />
            <span className="rounded-[2px] bg-surface/40" />
            <span className="rounded-[2px] bg-surface" />
          </span>
          Staffplan
        </Link>
        <nav className="flex items-center gap-1" aria-label="Main">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors",
                  active ? "bg-ink/7 text-ink" : "text-ink-2 hover:bg-ink/4 hover:text-ink",
                )}
              >
                <Icon size={15} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1.5 text-[13px] text-ink-2" aria-live="polite">
          {store.saving ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Saving…
            </>
          ) : (
            <>
              <Check size={14} /> Saved
            </>
          )}
        </div>
      </header>

      {store.sample && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-line bg-accent/8 px-5 py-1.5 text-[13px]">
          <span>
            You&rsquo;re looking at sample data: a made-up team so you can see how everything fits together.
          </span>
          <Button size="sm" onClick={() => setConfirmClear(true)}>
            Clear it and start fresh
          </Button>
        </div>
      )}

      <main className="flex min-h-0 flex-1 flex-col">{children}</main>

      {store.error && (
        <div
          role="alert"
          className="fade-in fixed bottom-5 left-1/2 z-50 flex max-w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-xl bg-ink py-2.5 pr-2 pl-4 text-sm text-surface shadow-pop"
        >
          <span>{store.error}</span>
          <IconButton label="Dismiss" onClick={store.dismissError} className="text-surface/70 hover:bg-surface/15 hover:text-surface">
            <X size={15} />
          </IconButton>
        </div>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Clear the sample data?"
          confirmLabel="Clear sample data"
          danger
          onConfirm={() => void store.clearSample()}
          onClose={() => setConfirmClear(false)}
        >
          This removes the sample people, projects and hours, including any changes you made to them, and leaves you
          with an empty workspace. It can&rsquo;t be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Standard scrolling page with a title row. The schedule doesn't use this: it manages its own scrolling. */
export function Page({
  title,
  subtitle,
  actions,
  children,
  back,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-6 pt-6 pb-16">
        {back && (
          <Link href={back.href} className="mb-2 inline-block text-[13px] text-ink-2 hover:text-ink">
            ← {back.label}
          </Link>
        )}
        <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-tight font-semibold tracking-tight">{title}</h1>
            {subtitle && <div className="mt-1 text-ink-2">{subtitle}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}
