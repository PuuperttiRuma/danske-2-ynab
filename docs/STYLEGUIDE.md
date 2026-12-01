# Style guide

How code in this repo is written. It records decisions already made, not
aspirations. If something here turns out to be wrong, change the guide in the
same commit as the code and add a line to `docs/DECISIONS.md`.

`npm run check` is the enforcement: TypeScript strict, vitest, and Prettier. What
Prettier cannot decide is written down below.

## Language and runtime

- TypeScript, `strict`, ESM, Node >= 22. Run code with `tsx`, never `ts-node`.
- Relative imports end in `.js` (`import { x } from "./map.js"`) because ESM
  resolves the emitted filename, not the source one.
- Import order: node built-ins, then external packages, then local modules.
- `import type` for anything used only as a type.
- No default exports. Named exports only, so renames stay greppable.
- No `any`. Use `unknown` and narrow it.

## Formatting

- Prettier defaults: double quotes, 2 spaces, semicolons, 80 columns, trailing
  commas. Do not fight it; do not add a `.prettierrc` without a reason in
  `docs/DECISIONS.md`.
- **Always use braces** for `if` / `else` bodies, even one-liners:

  ```ts
  if (command) {
    process.exitCode = 1;
  }
  ```

  Decided 2026-12-01. The repo-wide sweep that introduced this is listed in
  `.git-blame-ignore-revs`.
- Blank line between logical blocks inside a function; no blank line at the top
  or bottom of a block.
- Prefer early returns over nesting. A function that needs more than three
  levels of indentation is a function that wants splitting.

## Names

- `camelCase` for variables and functions, `PascalCase` for types, interfaces and
  classes, `SCREAMING_SNAKE_CASE` for module-level constants.
- Booleans read as assertions: `dryRun`, `isExpectedHeader`, `hasLedger`.
- Name things after what they mean in this domain, not what they are: a
  `BankTransaction` is a row the bank sent, a `NewTransaction` is the payload
  YNAB accepts.

## Module shape

One pipeline stage per file, in `src/`:

| File | Role | I/O |
|---|---|---|
| `config.ts` | read and validate `.env` | env only |
| `danske.ts` | CSV parsing | pure |
| `map.ts` | bank row -> YNAB payload | pure |
| `ledger.ts` | what was already sent | file |
| `import.ts` | plan and send | file + network |
| `ynab.ts` | HTTP client | network |
| `cli.ts` | arguments and rendering | stdout |

- Pure modules take everything as arguments and return values. They never read
  `process.env`, open files or call the network, so they are testable in
  isolation. `map.ts` is the strictest example: the account id is a parameter.
- Side effects live at the edges. `sendPlan()` is the only function that writes
  to YNAB.
- Functions are named and short. If a function needs a comment to explain what it
  does, it usually needs a better name instead.

## Comments

- `///` doc comments on a module's purpose, and on any function whose *why* is
  not obvious. Three slashes, not two, for anything attached to a declaration.
- Explain decisions, not mechanics. `/// Rounded because 12.34 * 1000 is
  12339.999999999998 in binary floating point` earns its space. `// increment i`
  does not.
- Document limits that come from somewhere else (YNAB's 36-character
  `import_id`, its 200-character memo) next to the constant.

## Domain rules that shape the code

- **Money.** Euros exist only inside `danske.ts`. Everything after `map.ts` is
  integer YNAB milliunits. Never hold both in one variable, never use floats
  after the mapping boundary.
- **Dates.** ISO `YYYY-MM-DD` everywhere except the parser's input, which accepts
  `dd.mm.yyyy`.
- **Errors.** Throw over returning `undefined`. Messages are for humans and
  include the context needed to act: file name, row number, raw line, missing
  environment variable names.
- **Never log secrets.** Error messages deliberately exclude request configs
  because those carry the `Authorization` header.
- **No silent data loss.** A row that cannot be parsed is reported with its line
  number, never dropped. A skipped row is shown with a reason, never hidden.
- **Dry run is the default.** Any new write path is dry-run-first and needs an
  explicit `--commit` (or `DRY_RUN=false`) to act.

## Tests

- `vitest`, files in `test/`, named after the module (`map.test.ts`).
- One `describe` per exported function, then one `it` per behaviour.
- Test names state the behaviour, not the implementation:
  "gives identical rows different ids", not "calls counter twice".
- Fixtures live in `test/fixtures/` and are anonymised. Never commit a real
  statement, and never a real token.
- Use temp directories (`mkdtempSync`) for anything that touches the file
  system; never write into the repo during a test.

## Git hygiene

- Small commits, one logical change each, message type `feat` / `fix` / `chore` /
  `test` / `docs` / `style`.
- Pure formatting commits go on their own branch, and their full hash goes into
  `.git-blame-ignore-revs` so `git blame` keeps pointing at the change that
  mattered.
- Enable it in a fresh clone:

  ```bash
  git config blame.ignoreRevsFile .git-blame-ignore-revs
  ```

- Never `git add -A`. Name paths explicitly, and check that no `.csv`, `.env` or
  statement is staged.
