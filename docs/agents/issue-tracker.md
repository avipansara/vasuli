# Issue tracker: Local Markdown

Issues and specs for this repo live as Markdown files in `.scratch/`.
The directory is Git-ignored and local to each checkout. Tickets are not shared
through Git; coordinate another way when a collaborator needs them.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at
  `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`
- Never combine multiple tickets into one file
- Triage state is recorded as a `Status:` line near the top of each issue file,
  using the labels in [triage-labels.md](triage-labels.md)
- Ticket execution state is recorded separately as an `Implementation:` line:
  `unclaimed`, `claimed`, `blocked`, or `resolved`
- The claim fields and lock below exist so parallel or resumed agent runs don't
  collide. A single agent working a ticket start to finish only needs the
  `Implementation:` line.
- Claimed tickets record `Worker`, `Claimed at`, and `Review rounds` fields so a
  resumed task can reconstruct ownership and feedback state
- A feature may use `.scratch/<feature-slug>/implementation.lock` to prevent two
  shared-worktree implementation tasks from dispatching writers concurrently;
  acquire it with an atomic create that fails if the file already exists
- Performance efforts store a summarized `report.json` and raw run evidence
  under `.scratch/<feature-slug>/results/`. The E2E workflows write CI timing to
  `.scratch/detox-e2e-performance/measurements/` despite the legacy name
- Comments and conversation history append under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a file under `.scratch/<feature-slug>/`, creating the directory when
needed.

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or
issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The map has one child file per ticket.

- Map: `.scratch/<effort>/map.md`
- Child ticket: `.scratch/<effort>/issues/NN-<slug>.md`
- Blocking: a `Blocked by: NN, NN` line near the top
- Frontier: open, unblocked, and unclaimed ticket files, ordered by number
- Claim: set `Implementation: claimed` and fill in `Worker` and `Claimed at`
- Resolve: append the answer under `## Answer`, set
  `Implementation: resolved`, and update the map
