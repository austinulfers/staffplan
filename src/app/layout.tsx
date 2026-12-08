import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { getSnapshot } from "@/lib/db";
import { StoreProvider } from "@/lib/store";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Staffplan", template: "%s · Staffplan" },
  description: "Plan a team's time across projects, and look back at where it went.",
};

/**
 * Loads the dataset once per page load and hands it to the client store. SQLite reads are
 * synchronous, so `connection()` is what tells Next.js to run this per request rather than
 * baking one snapshot into the build.
 */
async function Workspace({ children }: { children: React.ReactNode }) {
  await connection();
  const snapshot = getSnapshot();
  return (
    <StoreProvider snapshot={snapshot}>
      <AppShell>{children}</AppShell>
    </StoreProvider>
  );
}

function Loading() {
  return (
    <div className="flex h-full flex-col">
      <div className="h-[52px] shrink-0 border-b border-line bg-surface" />
      <div className="flex flex-1 items-center justify-center text-ink-2">Loading…</div>
    </div>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full">
        <Suspense fallback={<Loading />}>
          <Workspace>{children}</Workspace>
        </Suspense>
      </body>
    </html>
  );
}
