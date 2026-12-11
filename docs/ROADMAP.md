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

## 🔵 M5 — Nothing twice (Now)

**Goal:** never create a transaction the budget already has — including the ones
this tool did not create. Today the ledger and `import_id` only know our own
writes, so a transaction entered by hand in YNAB is invisible to us and gets
duplicated.

- [ ] Decide and record the matching rule: exact amount in milliunits, date within
      a small window (start with ±1 day), payee normalised (`))))` stripped,
      case/whitespace collapsed), strongest match first, **one-to-one** so one
      YNAB transaction can absorb at most one bank row. Also decide how far back
      to fetch (`--since`, default ~45 days before the earliest row).
- [ ] `src/ynab.ts` — read the target account's transactions since a date
      (read-only; no new write path, NR-4 stands)
- [ ] `src/match.ts` (pure) — bank rows + YNAB transactions -> matches, each with
      a confidence and a plain-language reason
- [ ] Dry run prints matched rows as `already in YNAB (matched: <date> <amount>
      <payee>)` and never sends them
- [ ] `--send-matched` escape hatch for a genuinely new row that looks like an old
      one; the match report stays visible so the override is always informed
- [ ] Tests: a hand-entered YNAB transaction is not duplicated; two identical rows
      where only one is in YNAB sends exactly one; `Gradia Ykkonen ))))` matches
      `Gradia Ykkonen`; differing amounts never match
- [ ] `npm run duplicates` — read-only scan that lists likely duplicate pairs
      already in the budget, so they can be deleted by hand in YNAB
- [ ] End-to-end: enter a transaction by hand in YNAB, drop an overlapping
      statement, confirm zero duplicates and that the row is reported
- [ ] Commit: `feat: match bank rows against existing ynab transactions`

## M6 — Make it livable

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
