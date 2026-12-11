# danske-2-ynab

A command-line tool that turns Danske Bank (Finland) CSV exports into YNAB
transactions. Drop a statement in `inbox/`, and its rows appear in my budget.

```console
$ npm run import -- inbox/statement.csv
  line  date        amount      payee              note
  ----  ----------  ----------  -----------------  ---------------
  2     2024-02-01  −12,50 €    K-Market; Kamppi   send
  3     2024-02-02  −5,00 €     Varaus             skip: reservation
  4     2024-02-03  1 000,00 €  Kioski             skip: pending

statement.csv: 3 rows, 1 to import, 0 already imported, 0 already in YNAB, 2 skipped, 0 error(s)
Target: budget 91c1f5c3-…, account 6003cf12-…
Ledger: logs/imported.jsonl (0 known import ids)
Dry run: nothing was sent. Re-run with --commit to write to YNAB.
```

> **How this was built.** Essentially all of the code here was written by [OpenCode](https://opencode.ai)
> and DeepSeek v4.1 Flash Free. I wrote only a seed API call a long time ago.
> The idea was to experiment with AI-assisted coding and see how fast I could
> create a useful but simple tool.
>
> I did the job a tech lead does: wrote the brief and requirements, made each
> architectural decision, reviewed the vast majority of commits in `NeoVim`
> before it landed, ran the real imports, and pushed back when the output was
> wrong or a design was weak. The collaboration rules live in
> [`AGENTS.md`](AGENTS.md), the reasoning in [`docs/DECISIONS.md`](docs/DECISIONS.md),
> and the coding conventions in [`docs/STYLEGUIDE.md`](docs/STYLEGUIDE.md).

## What it does

- **Parses** Danske's export format: `;`-separated, quoted, ISO-8859-1 _and_
  UTF-8 with BOM, Finnish decimal commas and space thousands separators.
- **Segments** pending rows out of the way. The bank re-sends those after
  settlement with a new date, which would create duplicates.
- **Maps** euros to YNAB milliunits and builds a stable `import_id` per row.
- **Sends** through the YNAB API, one transaction at a time, with 429 backoff.
- **Watches** `inbox/` so a dropped statement imports itself.

## Design notes

The interesting part is not the API call. It is making the tool safe enough to
leave running unattended.

| Property                           | How it is achieved                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Dry run by default**             | Nothing is written without `--commit` (or `DRY_RUN=false`).                                                                                |
| **Idempotent**                     | A local append-only ledger skips known rows before the API is called; `import_id` makes YNAB reject duplicates even if the ledger is lost. |
| **Create-only**                    | The client has no update or delete methods. The final say on every transaction stays in YNAB: imports arrive unapproved.                   |
| **No silent data loss**            | A row that fails to parse is reported with its line number and the raw text. A file with any such row is not half-imported.                |
| **Reversible by hand**             | Handled files move to `processed/YYYY-MM/`; failures move to `failed/` with an `.error.txt` sidecar. Nothing is deleted or overwritten.    |
| **No secrets, no account numbers** | The token lives in `.env` only. Filenames in log output are redacted, since Danske names exports after the account.                        |

Money changes unit exactly once, at the `map` stage: euros before, integer
milliunits after, never both in one variable.

## Pipeline

Each stage is a separate module with a single responsibility, and the pure ones
touch neither the network nor the filesystem.

```
inbox/*.csv
  → danske.ts     decode + parse        pure
  → map.ts        euros → milliunits    pure
  → ledger.ts     what was already sent file
  → import.ts     plan and send         file + network
  → ynab.ts       HTTP client           network
  → lifecycle.ts  processed/ or failed/
```

## Quickstart

Create a personal YNAB token at YNAB → Account Settings → Developer Settings.

```bash
npm install
cp .env.example .env          # paste the token here
npm run budgets               # prints budget and account ids
```

Copy the printed ids into `YNAB_BUDGET_ID` and `YNAB_ACCOUNT_ID` in `.env`.

Export a statement as CSV from the Danske Bank web portal, drop it in `inbox/`,
then:

```bash
npm run parse  -- inbox/statement.csv             # offline, no network
npm run import -- inbox/statement.csv             # dry run: reads the account
npm run import -- inbox/statement.csv --commit    # actually send
npm run watch  -- --commit                        # import whatever lands in inbox/
```

## Development

```bash
npm run check    # typecheck + tests + prettier
npm test         # offline: no network in any test
npm run format
```

Node >= 22, TypeScript strict, ESM, `tsx`, `vitest`. No build step.

## Status

Working end to end against a real budget: parse, map, dedupe, send, archive, and
a folder watcher. What is left is documented in
[`docs/ROADMAP.md`](docs/ROADMAP.md).

Deliberately out of scope for v1, and recorded as such:

- one bank, one account, one budget (per-folder config is deferred, not forgotten)
- no category assignment — YNAB categorises from the payee, which it did
  correctly on the first real import
- no UI, no notifications, no reconciling

## Docs

| File                                             | Contents                                     |
| ------------------------------------------------ | -------------------------------------------- |
| [`docs/PROJECT-BRIEF.md`](docs/PROJECT-BRIEF.md) | Mission, success criteria, non-goals         |
| [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md)   | Functional and non-functional requirements   |
| [`docs/ROADMAP.md`](docs/ROADMAP.md)             | Milestones, and what is next                 |
| [`docs/DECISIONS.md`](docs/DECISIONS.md)         | Every decision, with the reason and its date |
| [`docs/STYLEGUIDE.md`](docs/STYLEGUIDE.md)       | How the code is written                      |
| [`AGENTS.md`](AGENTS.md)                         | How the agent and I work together            |

## License

ISC
