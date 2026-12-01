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

## 🔵 M1 — Talk to YNAB correctly (Now)

**Goal:** prove auth + config work, and print the IDs I need.

- [x] Replace `ts-node/esm` with `tsx`; scripts `dev`, `budgets`, `typecheck`, `test`, `check`
- [x] Install `vitest`, remove `ts-node`, move axios/dotenv to dependencies
- [x] `src/config.ts` — env parsing with a helpful error listing what's missing
- [x] `src/ynab.ts` — thin client: budgets, accounts, createTransaction, 429 backoff
- [x] `src/cli.ts` — `npm run budgets` prints a table of budget + account IDs
- [x] Ran against the real token: `Tommin Oma`, `TESTI`, `Yhteinen` visible
- [ ] Pick the target account and fill `YNAB_BUDGET_ID` / `YNAB_ACCOUNT_ID` in `.env`
- [x] Commit: `feat: add ynab client and config bootstrap`

## M2 — Parse the CSV (no network)

**Goal:** turn a Danske CSV into a typed array or die trying — with tests.

- [ ] Add anonymized fixtures (2-3 files: happy path, umlauts, weird row)
- [ ] `src/danske.ts` — `parseDanskeCsv(text): BankTransaction[]` (pure)
- [ ] Handle: separator, decimal comma, `dd.mm.yyyy`, encoding/BOM, blank rows, bad rows
- [ ] Vitest unit tests incl. a deliberately broken row -> clear error with row number
- [ ] `npm run parse -- <file>` — prints the table, touches no network
- [ ] Commit: `feat: parse danske csv exports`

## M3 — Import with idempotency

**Goal:** the actual value. Dry run first, then commit.

- [ ] `src/map.ts` — euros -> milliunits, `import_id`, payee/memo mapping (pure)
- [ ] `--dry-run` report (default) and `--commit`
- [ ] Local ledger `logs/imported.jsonl` + `import_id` as double safety net
- [ ] Test: import same fixture twice -> second run sends 0 transactions
- [ ] First real import into YNAB (small file, reviewed in YNAB afterwards)
- [ ] Commit: `feat: import transactions with dry-run and dedupe`

## M4 — The folder workflow

**Goal:** drop-and-forget.

- [ ] `src/watch.ts` with chokidar + startup sweep
- [ ] File lifecycle `inbox/` -> `processed/YYYY-MM/` or `failed/` + `.error.txt`
- [ ] `npm run watch`
- [ ] Start with a real bank export, end-to-end
- [ ] *(optional)* systemd user service so it survives reboots
- [ ] Commit: `feat: watch inbox folder end to end`

## M5 — Make it livable

- [ ] README quickstart (3 commands), troubleshooting section
- [ ] *(optional)* payee cleanup rules file
- [ ] *(optional)* category mapping

## Parking lot (deliberately not now)

- Multiple banks / OFX / PDF inputs
- Web UI or TUI
- Auto-approving or reconciling
- Category auto-assignment
- Notifications (desktop/Slack)

## How the assistant runs this

1. At session start: read this file + `git status`, then say in <=3 lines where we are.
2. Pick exactly one unchecked box, put it in the todo list, do it.
3. Tick the box in this file in the same commit as the code.
4. At a green checkpoint: `npm run check`, commit, tell Tommi one line.
5. Push at the end of a milestone (or when Tommi says "ship").
6. Every reply ends with `Next: <one concrete action>`.
