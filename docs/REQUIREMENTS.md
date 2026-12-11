# Requirements — danske-2-ynab

> Status: v1.0. Items marked OPEN need a decision from Tommi.
> Items marked DEFAULT have a chosen default that Tommi can veto.

## 1. Functional requirements

### Input & watching
- **FR-1** DEFAULT: Watch an `inbox/` folder and process `.csv` files as they appear.
  Also sweep existing files on startup (so a crash never strands a file).
  *Implementation: `chokidar` over raw `fs.watch`.*
- **FR-2** Parse Danske Bank Finland CSV exports (confirmed from a real export):
  - header `Pvm;Luokka;Alaluokka;Saaja/Maksaja;Määrä;Saldo;Tila;Tarkastus`, every field quoted
  - ISO-8859-1 or UTF-8 (with or without BOM), CRLF or LF
  - decimal comma, space as thousands separator (`-1 234,56`)
  - Finnish dates (`dd.mm.yyyy`), negative = outflow
  - `Luokka`/`Alaluokka` are padded with trailing spaces -> trim
  - `Saldo` can be empty -> `null`
- **FR-3** OPEN: multiple accounts in one file — split per account, or reject?

### Mapping to YNAB
- **FR-4** Map each row to a YNAB transaction:

  | YNAB field | Source |
  |---|---|
  | `account_id` | `.env` (`YNAB_ACCOUNT_ID`) |
  | `date` | booking date, normalized to `YYYY-MM-DD` |
  | `amount` | euros x 1000, integer milliunits, outflow negative |
  | `payee_name` | `Saaja / Maksun saaja` (raw in v1) |
  | `memo` | not set in v1 — YNAB categorises from the payee (see DECISIONS) |
  | `cleared` | `cleared` — same as YNAB's own importer |
  | `approved` | `false` |
  | `import_id` | `YNAB:<milliunits>:<date>:<n>`, see FR-5 |

- **FR-5** **Idempotency.** Compute a stable `import_id` per row (<=36 chars,
  exactly the string YNAB's own web importer writes for the row).
  Re-importing the same row must be a no-op both via `import_id` and via a local
  ledger of already-sent ids.
- **FR-6** **Skip pending rows.** Do not import rows where `Tila` is `Odottaa`,
  and do not import rows where `Saaja/Maksaja` is `Varaus`. The bank re-sends them
  later with the settlement date, which would create duplicates. Skipped rows are
  shown in the dry-run table with a reason, never silently dropped.
- **FR-7** DEFAULT: raw payee names in v1 (`K-CITYMARKET 1234 HELSINKI` stays as-is).
  A cleanup rules file can come later.

### Safety & output
- **FR-8** **Dry run by default.** Print a table (date, amount, payee, memo) and a
  summary count. Only `--commit` (or `DRY_RUN=false`) writes to YNAB.
- **FR-9** Rate-limit aware: batch where the API allows it, back off on 429.
- **FR-10** File lifecycle: `inbox/` -> `processed/YYYY-MM/` on success,
  `inbox/` -> `failed/` + `<file>.error.txt` on parse/API failure. Never delete input.
- **FR-11** Log every imported transaction to `logs/YYYY-MM.jsonl` (append-only,
  one line per row) plus a human-readable console summary.
- **FR-12** `npm run budgets` — print budgets and their accounts with IDs, so
  discovering `YNAB_BUDGET_ID` / `YNAB_ACCOUNT_ID` does not require reading the API docs.

### Configuration
- **FR-13** Config via `.env`: `YNAB_TOKEN`, `YNAB_BUDGET_ID`, `YNAB_ACCOUNT_ID`,
  `DRY_RUN` (default `true`). Validated at startup with an actionable error message.
- **FR-14** `.env.example` committed; `.env` never committed.
- **FR-15** LATER: a per-folder config file (`inbox/danske-80.json`) that declares
  which budget and account that folder feeds, so one script can serve several
  accounts. v1 uses the single pair in `.env`.
- **FR-16** Committed test fixtures are mechanically anonymized (payees replaced,
  amounts jittered, dates shifted). Never commit a real export.
- **FR-17** **Duplicate detection across importers.** Our `import_id` must be
  byte-identical to what YNAB's web importer would write for the same row, so a
  statement imported by either path collides and YNAB refuses the second copy.
  Before sending, read the target account's existing `import_id`s with
  `since_date` set to the earliest row in the statement, and skip rows already
  present. No fuzzy payee matching: a manual entry YNAB never matched is
  duplicated rather than guessed at. Transfers are not excluded: a manual or
  scheduled transfer has no `import_id`, so its bank row is sent, and YNAB
  matches the incoming cleared transaction to it.

## 2. Non-functional requirements

- **NR-1** TypeScript strict mode; `npm run typecheck` clean.
- **NR-2** Parser and mapper are pure functions with unit tests (fixtures = anonymized CSVs).
- **NR-3** Importer tested against a mocked HTTP layer (no network in tests).
- **NR-4** Create-only: the code must not contain update/delete/reconcile calls.
- **NR-5** Fail loud: every error message includes the file and row number.
- **NR-6** One-command start (`npm run watch`), one-command check (`npm run check`).

## 3. Open questions

1. ~~A real CSV sample~~ — answered: see FR-2.
2. ~~Transfers / pending~~ — answered: see FR-6 (skip `Odottaa` and `Varaus`).
3. One fixed YNAB account for v1; per-folder config is FR-15 (later).
4. Started by hand with `npm run watch -- --commit`; a systemd user service is
   still optional and has not been built (deferred to M6).
5. ~~A manual or scheduled transfer has `import_id: null`~~ — answered: it is
   not a hole. The bank row is sent like any other; YNAB matches the incoming
   cleared transaction to the manual/scheduled transfer, which is exactly the
   confirmation the scheduled transaction needs. Never exclude transfers. See
   DECISIONS 2026-12-11.
