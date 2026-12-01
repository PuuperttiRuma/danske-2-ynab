# AGENTS.md — danske-2-ynab

## What this project is

A CLI + folder watcher that converts Danske Bank (Finland) CSV exports into YNAB
transactions via the official YNAB API. Drop a `.csv` in `inbox/`, and the
transactions appear in my budget.

Read before working:
- `docs/PROJECT-BRIEF.md` — mission, success criteria, non-goals
- `docs/REQUIREMENTS.md` — FR/NR list, open questions
- `docs/ROADMAP.md` — **the only source of truth for what to do next**
- `docs/DECISIONS.md` — why things are the way they are

## Golden rules

1. **Never commit secrets.** `YNAB_TOKEN` lives only in `.env`. No tokens in code,
   tests, fixtures, logs, examples or commit messages. If you find one, stop and
   tell Tommi immediately.
2. **Never hardcode IDs or names.** Budget and account IDs come from `.env`.
   Do not resurrect `"Tommin Oma"`-style lookups.
3. **Dry run is the default.** Nothing is written to YNAB without an explicit
   `--commit` (or `DRY_RUN=false`).
4. **Create-only.** Never update, delete, approve or reconcile existing YNAB data.
5. **No silent data loss.** An unparseable row or failed file is reported and moved
   to `failed/` with a `.error.txt` sidecar. Never swallow an error, never drop a row.
6. **Do not recreate `index.js`.** It was stale generated output and is gone on purpose.
7. **Ask before adding a dependency.** Prefer Node built-ins.
8. **Never stage with `git add -A` or `git add .`.** Name the paths explicitly.
   Before every commit, read `git status` and confirm no `.csv`, `.env`, statement,
   or other personal data is staged. Bank exports belong in `inbox/`, never in git.

## Stack and commands

- Node >= 22, TypeScript (strict, ESM), runner `tsx`, tests `vitest`.
- `npm run dev` — CLI entrypoint
- `npm run budgets` — list budgets and accounts with IDs (proves auth works)
- `npm run parse -- <file.csv>` — parse a CSV, no network
- `npm run watch` — watch `inbox/`
- `npm run check` — typecheck + tests + prettier check
- Never run `npm run watch` against the real `.env` while developing a parser.

## Layout

```
src/
  config.ts     env parsing + validation
  ynab.ts       YNAB API client (network only)
  danske.ts     CSV parser (pure, no network)
  map.ts        BankTransaction -> YNAB transaction (pure)
  import.ts     orchestration: parse -> map -> dedupe -> send
  watch.ts      folder watcher + file lifecycle
  cli.ts        argument parsing, dry-run rendering
inbox/ processed/ failed/ logs/     runtime dirs, gitignored
test/fixtures/                      anonymized CSVs
docs/                               brief, requirements, roadmap, decisions
```

## Conventions

- Pipeline stages are pure functions: parse -> map -> send. Tests live next to the
  stage, not in one giant file.
- Money: euros only inside the parser. Everything after mapping is YNAB
  milliunits (integer, x1000). Never mix them in one variable.
- Dates: ISO `YYYY-MM-DD` everywhere except the parser, which accepts `dd.mm.yyyy`.
- Errors: include file name + row number + the raw line. `throw` over `return undefined`.
- Match existing style (Prettier, double quotes, 2 spaces).
- Small diffs. Do not reformat or refactor unrelated code in the same commit.

## Working across machines

The repo is the handoff. OpenCode sessions live on the machine running the
background service, so a conversation does not travel between computers.
`AGENTS.md` and `docs/` are the memory that does.

**Leaving a machine**
1. `git status` must be clean. Commit explicit paths and push.
2. `.env` and `inbox/*.csv` stay behind on purpose (gitignored, personal).

**Arriving at a machine**
1. `git pull` (or `git clone`), then `npm install`.
2. Recreate `.env` from `.env.example`; `npm run budgets` reprints the ids.
3. `npm run check` should be green.
4. Open OpenCode in the repo and say "where were we?" — read `docs/ROADMAP.md`
   and `git status`, then give the 3-line orientation card.

## Project management protocol (this is part of the job)

- **Session start:** read `docs/ROADMAP.md`, run `git status`, then state in <=3 lines:
  where we are, what's next, anything dirty.
- **One item at a time.** Keep the todo list in sync; mark items done immediately.
- **Green checkpoint** = `npm run check` passes and a dry run was shown. Commit with
  `type(scope): summary` (feat/fix/chore/test/docs). Tick the roadmap box in the
  same commit.
- **Push** at the end of a milestone, or when Tommi says "ship". Branch per
  milestone (`feat/m2-parser`); merge to `main` when the milestone is green.
- **Record decisions** in `docs/DECISIONS.md` in the same session they are made.
- **End every reply** with `Next: <one concrete action>`.
- **At most 2 questions per reply**, always with a recommended default.
- If Tommi says "lost" / "where were we": give a 3-line orientation card
  (goal / last done / next).
- Tommi has ADHD. Protect him from ambiguity: propose defaults, never leave a
  session without a written next step, prefer many small commits over one big one.

## Review protocol (added 2026-12-01, at Tommi's request)

Tommi reviews the work as it happens, not afterwards. These rules are not
optional and apply even when a task feels obvious or small.

1. **One checkbox per turn.** Do exactly one item from `docs/ROADMAP.md`, then
   stop and report. Do not bundle several boxes into one turn, even if they are
   closely related.
2. **Report files and one-line summaries, not diffs.** After every change, list
   the files touched with a sentence or two (ideally one line) on what changed in
   each. Tommi reads the code himself in his editor or with `nvim`.
3. **Ask before every commit.** No commit without an explicit "yes" from Tommi.
   Same for `git push`. "Continue" is not consent to commit.
4. **Say what to look at.** Before asking for approval, state in plain words what
   the change does, why it is shaped that way, and which file/function deserves
   the closest read. Questions come with a recommended default.
