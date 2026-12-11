# Decision log

Newest first. Every decision gets: date, decision, why. If a decision is
reversed, add a new entry instead of editing the old one.

| Date | Decision | Why |
|---|---|---|
| 2026-12-11 | `import_id` is `YNAB:<milliunits>:<date>:<n>`, the same string YNAB's own web importer writes (supersedes the `dnk:` format) | The tool replaces the web importer, so its output must be indistinguishable: the same statement imported by either path then collides on the id and YNAB refuses the duplicate. Verified against 1131 existing rows: the suffix counts (date, amount) pairs only, the payee is not part of the key |
| 2026-12-11 | The occurrence counter is assigned per (date, amount), in statement order | It reproduces the id set YNAB generates for the same statement. Accepted risk: a narrowed export containing only some of a group renumbers them, so a genuine row can be reported as already present. Overlapping exports keep that rare |
| 2026-12-11 | Dedupe is exact only: the local ledger plus the account's existing `import_id`s. No payee matching, no date window | Fuzzy matching would trade a rare duplicate for a chance of silently dropping a real transaction. The id covers every row either importer ever wrote; a manual entry YNAB never matched is accepted as a duplicate rather than guessed at |
| 2026-12-11 | Transactions are created `cleared: "cleared"` and unapproved | Same shape as the web importer's output. YNAB matches a manual uncleared entry to an imported cleared one, so ours has to look the same for that to work; approving stays the user's decision |
| 2026-12-11 | Transfers are sent like every other row; the tool never skips a row because a transfer with the same amount exists | A manual or scheduled transfer has `import_id: null`, so the id check cannot see it - and should not. The imported cleared row is what YNAB uses to confirm the scheduled transaction happened. Excluding transfers would leave every monthly transfer unconfirmed |
| 2026-12-11 | Existing ids are read with `since_date` set to the earliest row in the statement | The API offers a floor, not a range. Transactions after the statement's dates cannot collide, so the extra rows cost nothing and need no filtering |
| 2026-12-01 | Payee text is sent exactly as the bank wrote it, `))))` included | The marker means "paid contactlessly" (lähimaksu). Cleaning payees here would change the `import_id` hash and re-import the whole history; renaming or merging the payee inside YNAB looks the same and leaves `import_id` alone |
| 2026-12-01 | A file the parser cannot read at all is a plan error, not an exception | The watcher only quarantines a file whose plan carries errors; throwing meant a bad header left the file in `inbox/`, retried on every restart, with no sidecar |
| 2026-12-01 | A file is quarantined when any of its transactions fail to send | The ledger keeps the successful ones, so moving the file back after fixing the cause retries only the rest; leaving it in `inbox/` would look done while it is not |
| 2026-12-01 | A dry run leaves the file in `inbox/` | Nothing was imported, so archiving it would claim work that never happened |
| 2026-12-01 | Archive month comes from the file's mtime, for now | A statement can cover any date range, so mtime is only a stand-in; the real fix is to derive the month from the statement's own dates (recorded in ROADMAP M5) |
| 2026-12-01 | Use `fs.watch` from Node core instead of `chokidar` | `inbox/` is one flat directory, which inotify handles directly; no dependency is worth keeping when the platform already does the job |
| 2026-12-01 | Hand a file to the importer only after 500 ms of quiet | `fs.watch` fires while a copy is still in progress; parsing a half-written CSV would report phantom row errors |
| 2026-12-01 | A corrupt `logs/imported.jsonl` line aborts the import | A ledger we cannot read means we cannot tell what was already sent, and guessing risks duplicates |
| 2026-12-01 | The ledger is appended per transaction, not at the end of a run | A crash halfway through must not lose track of what already went out |
| 2026-12-01 | A file with any parse error is not sent at all | Half-importing a statement is worse than importing none; the file stays put and the error is reported |
| 2026-12-01 | No `memo` on imports; `Luokka`/`Alaluokka` are dropped | YNAB categorises from the payee automatically; revisit only if imports land in the wrong categories |
| 2026-12-01 | `import_id` is `dnk:<yyyymmdd>:<milliunits>:<payee hash>:<occurrence>` | Content-derived, so a row maps to the same id in every export; the payee is hashed to fit YNAB's 36-char limit, and `occurrence` separates genuinely identical rows (two coffees, same day, same price) |
| 2026-12-01 | Skip rows with `Tila=Odottaa` and payee `Varaus` | The bank re-sends them after settlement with a different date, which `import_id` cannot dedupe |
| 2026-12-01 | Parser returns `{ transactions, errors[] }` instead of throwing on a bad row | One malformed line should be reported with its line number, not abort or disappear |
| 2026-12-01 | Test fixtures are generated mechanically from a real export | More reliable than hand-anonymizing; the generator replaces payees, jitters amounts, shifts dates |
| 2026-12-01 | Per-folder account config is deferred (FR-15) | v1 targets one account; the folder idea is recorded and cheap to add later |
| 2026-12-01 | Amounts are integers in YNAB milliunits (euros x1000) after mapping | YNAB API unit; floats would introduce rounding drift |
| 2026-12-01 | Imported transactions are `uncleared` and unapproved | I keep the final say in YNAB; auto-approving hides mistakes |
| 2026-12-01 | Dedupe uses `import_id` **and** a local ledger | `import_id` is server-side insurance, the ledger lets us skip the API call entirely |
| 2026-12-01 | Dry run is the default; writing requires `--commit` | Safe to run unattended |
| 2026-12-01 | Config via `.env`, never hardcoded IDs | Removes the `"Tommin Oma"` lookup and keeps secrets out of git |
| 2026-12-01 | Replace `ts-node/esm` with `tsx` | `--loader` is deprecated on modern Node (we run Node 25) |
| 2026-12-01 | Keep `axios` for now instead of native `fetch` | Already in use and familiar; revisit if the dependency becomes annoying |
| 2026-12-01 | Delete `index.js` | Stale compiled output; it also contained a leaked token |
| 2026-12-01 | Leaked token revoked instead of rewriting git history | Revocation is what closes the hole; history rewrite is optional cleanup |
