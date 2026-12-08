# Staffplan

Plan a team's time across projects week by week, and look back at where the time went.

Built for a team lead who needs to answer two kinds of question:

- **Looking ahead:** who is on what, who is overloaded, who has room?
- **Looking back:** how much time did a project take, who spent it, and how did that compare with the plan?

## Running it

```bash
pnpm install
pnpm dev        # http://localhost:3210, with live reload
```

For day-to-day use, the production build is faster:

```bash
pnpm build
pnpm start      # http://localhost:3210
```

Requires Node 22.13 or newer (developed on Node 25). It uses Node's built-in SQLite driver,
so there is nothing native to compile; Node prints an "ExperimentalWarning" about it on
start, which is harmless.

## How it works

**Schedule** is the main screen: one row per person (or per project), one column per week.
Click a cell and type hours; drag or Shift-click across weeks and type once to fill a run.
Arrow keys move, Enter edits, Delete clears, ⌘Z undoes. Type `50%` to mean half of that
person's week. The summary row for each person shows their load against capacity, with a
split bar of the projects that make it up, and turns red when they are over.

**Plan and actuals.** Every person-project-week holds two numbers: what was *planned* and,
optionally, what was *actually* worked. Switch the schedule to **Actuals** to log real hours
for weeks that are done. You only need to touch the weeks that differed from the plan:

> Reports count logged hours where they exist, and the plan where they don't.

So the reports are useful from day one, and get more accurate the more you log.

**Projects** have a customer, a type (customer, internal or time off), a status (pipeline,
active, done), optional dates and an optional hours budget. Pipeline projects can be
scheduled like any other, and switched off in the schedule to see the load without them.
Time off is a project type: hours booked to it reduce a person's available capacity instead
of counting as work.

**Insights** and the project and person pages are the retrospective side: hours by project
and person over any date range, utilisation, the customer/internal split, budget burn, and
logged-versus-planned variance. Any range can be exported as CSV.

Nothing is ever hidden from history: marking a project done, archiving a person, or taking
someone off a project removes them from the forward-looking schedule but keeps every hour
already recorded. Only an explicit Delete removes history.

## Your data

Everything lives in one SQLite file, `data/staffplan.db` (git-ignored). Back it up by copying
that file (plus the `-wal` file next to it, if present) while the app is stopped. Set
`STAFFPLAN_DB=/some/other/path.db` to keep it elsewhere.

The app starts empty and offers to load sample data; a banner lets you clear the sample again.

## Scope and limits

- **Single user, no login.** It is meant to run on your own machine. Don't expose it to a
  network as it is: anyone who can reach it can edit it.
- **Weekly granularity.** Hours are per week, not per day.
- **No hire or leave dates.** For utilisation, a person counts from the first week they were
  ever scheduled; archived people stop counting after their last scheduled week.
- Putting it somewhere the whole team can use would mean swapping SQLite for a hosted
  database and adding sign-in. The data access is isolated in `src/lib/db.ts` and
  `src/app/actions.ts` to keep that change contained.

## Code map

| Path | What it is |
| --- | --- |
| `src/lib/db.ts` | SQLite schema, migrations and queries |
| `src/app/actions.ts` | Server actions: every write, with input validation |
| `src/lib/store.tsx` | Client-side store: holds the dataset, applies edits optimistically, undo |
| `src/lib/weeks.ts` | Week/date math (weeks are keyed by their Monday, all in UTC) |
| `src/lib/stats.ts`, `src/lib/report.ts` | Aggregations behind the reports |
| `src/components/schedule/` | The schedule grid |
| `src/components/charts.tsx` | Stacked weekly chart, date-range filter |
| `src/components/{projects,people,insights}/` | The other screens |
| `src/lib/sample.ts` | The built-in sample data set |

```bash
pnpm test       # unit tests for date math, report math and the database rules
pnpm lint
```

Built with Next.js (App Router), React, Tailwind CSS and TypeScript.
