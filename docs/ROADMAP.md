# Roadmap — danske-2-ynab

> Rule: **only one milestone is "Now" at a time.** Everything else is Later.
> Each milestone ends with: typecheck green, tests green, dry-run output pasted, committed, pushed.

## ✅ M0 — Safety net (done 2026-12-01)

- [x] Revoke the YNAB token that was committed in `index.js`
- [x] Create a new token, store it in `.env` as `YNAB_TOKEN`
- [x] Delete `index.js` (stale CommonJS build output)
- [x] Add `.env.example`
- [x] Add `AGENTS.md`
- [x] `.gitignore`: `inbox/`, `processed/`, `failed/`, `logs/`
- [x] `docs/` with brief, requirements, roadmap, decisions
- [ ] *(optional)* Scrub the old commit from history with `git filter-repo`.
      Not required now that the token is revoked.

## ✅ M1 — Talk to YNAB correctly (done 2026-12-01)

**Goal:** prove auth + config work, and print the IDs I need.

- [x] Replace `ts-node/esm` with `tsx`; scripts `dev`, `budgets`, `typecheck`, `test`, `check`
- [x] Install `vitest`, remove `ts-node`, move axios/dotenv to dependencies
- [x] `src/config.ts` — env parsing with a helpful error listing what's missing
- [x] `src/ynab.ts` — thin client: budgets, accounts, createTransaction, 429 backoff
- [x] `src/cli.ts` — `npm run budgets` prints a table of budget + account IDs
- [x] Ran against the real token: `Tommin Oma`, `TESTI`, `Yhteinen` visible
- [x] Pick the target account and fill `YNAB_BUDGET_ID` / `YNAB_ACCOUNT_ID` in `.env`
- [x] Commit: `feat: add ynab client and config bootstrap`

## ✅ M2 — Parse the CSV (done 2026-12-01)

- [x] Anonymized fixtures generated from a real export (latin1 + UTF-8 BOM)
- [x] `src/danske.ts` — `parseDanskeCsv(text)` (pure), row errors never thrown
- [x] Handle: quoted semicolons, thousands spaces, empty balance, bad rows, BOM
- [x] 14 vitest tests, including a deliberately broken row
- [x] `npm run parse -- <file>` — table + summary, touches no network
- [x] Verified against the real export: 101 rows, 99 to import, 2 skipped, 0 errors
- [x] Commit: `feat: parse danske csv exports`

## ✅ M3 — Import with idempotency (done 2026-12-01)

**Goal:** the actual value. Dry run first, then commit.

- [x] `src/map.ts` — euros -> milliunits, `import_id`, payee mapping (pure)
- [x] `--dry-run` report (default) and `--commit`
- [x] Local ledger `logs/imported.jsonl` + `import_id` as double safety net
- [x] Test: import same fixture twice -> second run sends 0 transactions
- [x] First real import into YNAB (small file, reviewed in YNAB afterwards)
- [x] Commit: `feat: import transactions with dry-run and dedupe`

## ✅ M4 — The folder workflow (done 2026-12-01)

**Goal:** drop-and-forget.

- [x] `src/watch.ts` with `fs.watch` + startup sweep (no new dependency)
- [x] File lifecycle `inbox/` -> `processed/YYYY-MM/` or `failed/` + `.error.txt`
- [x] `npm run watch`
- [x] Start with a real bank export, end-to-end (15 transactions sent, 3 recognised
      as already imported, a broken file quarantined with a sidecar)
- [ ] *(optional, not done)* systemd user service so it survives reboots
- [x] Commit: the folder workflow, in six commits

## ✅ M5 — Nothing twice (Done)

**Goal:** the tool replaces YNAB's web importer. Its output must be
indistinguishable from that importer's, so the two paths dedupe against each
other instead of doubling the budget.

- [x] Decide and record the rule: `import_id` = `YNAB:<milliunits>:<date>:<n>`,
      counted per (date, amount) in statement order; no payee matching
- [x] `src/map.ts` — the new id format, and `cleared: "cleared"`
- [x] `src/ynab.ts` — read the account's transactions since the earliest row
      (read-only; no new write path, NR-4 stands)
- [x] Import path: a row whose `import_id` is already in the account is reported
      as already in YNAB and not sent
- [x] Tests: the three identical Bar Baari rows get `:1 :2 :3`; a second run sends
      nothing; a row the web importer already has is not sent; a row it does not
      have is sent
- [x] End-to-end against the real budget: a range the web importer already holds
      creates nothing; a new range creates everything, `cleared`, unapproved
- [x] Commit: `feat: match ynab's own import ids`

## M6 — Make it livable

- [ ] `npm run reconcile -- <file.csv>` — read-only: bank day-by-day closing
      balance vs the YNAB cumulative balance, printing the day the difference
      moves and the bank rows that day with no YNAB counterpart. This is what
      found the missing 21,30 € Wolt row on 2026-03-31
- [ ] On a 409, re-read the account and check the id is actually live; if it is
      not, report "blocked by a deleted transaction" instead of "already in
      YNAB" (a deleted row keeps its `import_id` reserved, so the row can never
      be re-created with it — by us or by the web importer)
- [ ] README quickstart (3 commands), troubleshooting section
- [ ] Derive `processed/YYYY-MM/` from the statement's own dates, not the file's mtime
      (mtime is only a stand-in: a statement can cover any date range)
- [ ] *(optional)* payee cleanup rules file
      (such a rule must run **before** hashing, or it changes `import_id` and
      re-imports history; the trailing `))))` is a contactless-payment marker,
      not noise)
- [ ] *(optional)* category mapping

## Parking lot (deliberately not now)

- Per-folder config file so one script can serve several accounts (FR-15)
- Multiple banks / OFX / PDF inputs
- Web UI or TUI
- Auto-approving or reconciling
- Category auto-assignment (the CSV's `Luokka`/`Alaluokka` is good raw material)
- Notifications (desktop/Slack)

## How the assistant runs this

1. At session start: read this file + `git status`, then say in <=3 lines where we are.
2. Pick exactly one unchecked box, put it in the todo list, do it.
3. Tick the box in this file in the same commit as the code.
4. At a green checkpoint: `npm run check`, commit, tell Tommi one line.
5. Push at the end of a milestone (or when Tommi says "ship").
6. Every reply ends with `Next: <one concrete action>`.
