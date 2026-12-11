import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { loadConfig, loadToken } from "./config.js";
import type { Config } from "./config.js";
import { decodeCsv, parseDanskeCsv, skipReason } from "./danske.js";
import type { RowError } from "./danske.js";
import {
  budgetImportIds,
  buildPlan,
  earliestDate,
  sendPlan,
  splitByExisting,
  splitByLedger,
} from "./import.js";
import type { ImportPlan, PlannedRow } from "./import.js";
import { archiveFile, quarantineFile } from "./lifecycle.js";
import { Ledger } from "./ledger.js";
import { redactAccountNumbers } from "./redact.js";
import { INBOX_DIRECTORY, watchInbox } from "./watch.js";
import type { BudgetSummary } from "./types.js";
import { YnabClient } from "./ynab.js";

const USAGE = `danske-2-ynab

Usage:
  npm run budgets          List budgets and accounts with their ids
  npm run parse -- FILE    Parse a Danske CSV without touching YNAB
  npm run import -- FILE   Show what would be imported, write nothing
  npm run watch            Import every CSV that lands in inbox/

Options:
  --commit                 Actually write to YNAB (default is a dry run)`;

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case "budgets":
      await printBudgets();
      return;
    case "parse":
      await printParsedFile(args);
      return;
    case "import":
      await runImport(args);
      return;
    case "watch":
      await runWatch(args);
      return;
    default:
      console.log(USAGE);
      if (command) {
        process.exitCode = 1;
      }
  }
}

/// Prints budget ids and account ids so they can be copied into .env.
async function printBudgets(): Promise<void> {
  const client = new YnabClient(loadToken());
  const budgets = await client.getBudgets();

  if (budgets.length === 0) {
    console.log("This token can see no budgets.");
    return;
  }

  for (const budget of budgets) {
    console.log(`\nBudget: ${budget.name}  (id: ${budget.id})`);

    const accounts = (await client.getAccounts(budget.id)).filter(
      (account) => !account.deleted,
    );
    if (accounts.length === 0) {
      console.log("  (no accounts)");
      continue;
    }

    printTable(
      ["id", "name", "type", "balance"],
      accounts.map((account) => [
        account.id,
        account.closed ? `${account.name} (closed)` : account.name,
        account.type,
        formatMilliunits(account.balance, budget),
      ]),
    );
  }

  console.log(
    "\nCopy the budget id into YNAB_BUDGET_ID and the account id into YNAB_ACCOUNT_ID (see .env).",
  );
}

/// Parses one CSV and shows exactly what would be imported. No network.
async function printParsedFile(args: string[]): Promise<void> {
  const file = args.find((arg) => !arg.startsWith("--"));
  if (!file) {
    console.error("Usage: npm run parse -- <file.csv>");
    process.exitCode = 1;
    return;
  }

  const { transactions, errors } = parseDanskeCsv(
    decodeCsv(readFileSync(file)),
  );

  const rows = transactions.map((transaction) => {
    const reason = skipReason(transaction);
    return [
      String(transaction.line),
      transaction.date,
      formatEuros(transaction.amount),
      transaction.payee || "(no payee)",
      reason ? `skip: ${reason}` : "",
    ];
  });

  printTable(["line", "date", "amount", "payee", "note"], rows);

  const skipped = transactions.filter((tx) => skipReason(tx)).length;
  console.log(
    `\n${redactAccountNumbers(basename(file))}: ${transactions.length} rows, ` +
      `${transactions.length - skipped} to import, ${skipped} skipped, ` +
      `${errors.length} error(s)`,
  );

  for (const error of errors) {
    console.error(`  line ${error.line}: ${error.message}`);
  }
  if (errors.length > 0) {
    process.exitCode = 1;
  }
}

/// Shows what would be imported, row by row. Writes nothing unless `--commit`
/// (or `DRY_RUN=false`) is passed, and refuses to send at all when the parser
/// reported errors.
async function runImport(args: string[]): Promise<void> {
  const file = args.find((arg) => !arg.startsWith("--"));
  if (!file) {
    console.error("Usage: npm run import -- <file.csv> [--commit]");
    process.exitCode = 1;
    return;
  }

  const config = loadConfig();
  const commit = args.includes("--commit") || !config.dryRun;
  const ledger = new Ledger();
  const plan = buildPlan(file, config.accountId);
  const { toSend: newToLedger, alreadyImported } = splitByLedger(plan, ledger);

  const client = new YnabClient(config.token);
  const { toSend, alreadyThere } = await compareWithBudget(
    newToLedger,
    client,
    config,
  );

  const rows = [
    ...toSend.send.map(({ source, transaction }) => [
      String(source.line),
      transaction.date,
      // Milliunits back to euros, for display only.
      formatEuros(transaction.amount / 1000),
      transaction.payee_name ?? "(no payee)",
      "send",
    ]),
    ...alreadyImported.map(({ source, transaction }) => [
      String(source.line),
      transaction.date,
      formatEuros(transaction.amount / 1000),
      transaction.payee_name ?? "(no payee)",
      "already imported",
    ]),
    ...alreadyThere.map(({ source, transaction }) => [
      String(source.line),
      transaction.date,
      formatEuros(transaction.amount / 1000),
      transaction.payee_name ?? "(no payee)",
      "already in YNAB",
    ]),
    ...plan.skipped.map(({ source, reason }) => [
      String(source.line),
      source.date,
      formatEuros(source.amount),
      source.payee || "(no payee)",
      `skip: ${reason}`,
    ]),
  ].sort((left, right) => Number(left[0]) - Number(right[0]));

  printTable(["line", "date", "amount", "payee", "note"], rows);

  const rowsSeen = plan.send.length + plan.skipped.length + plan.errors.length;
  console.log(
    `\n${redactAccountNumbers(basename(file))}: ${rowsSeen} rows, ${toSend.send.length} to import, ` +
      `${alreadyImported.length} already imported, ` +
      `${alreadyThere.length} already in YNAB, ${plan.skipped.length} skipped, ` +
      `${plan.errors.length} error(s)`,
  );

  for (const error of plan.errors) {
    console.error(`  line ${error.line}: ${error.message}`);
  }

  if (plan.errors.length > 0) {
    console.error("\nNot importing: fix the parse errors above first.");
    process.exitCode = 1;
    return;
  }

  console.log(`Target: budget ${config.budgetId}, account ${config.accountId}`);
  console.log(`Ledger: ${ledger.path} (${ledger.size} known import ids)`);

  if (!commit) {
    console.log(
      "Dry run: nothing was sent. Re-run with --commit to write to YNAB.",
    );
    return;
  }

  if (toSend.send.length === 0) {
    console.log("Nothing new to send.");
    return;
  }

  const report = await sendPlan(client, config.budgetId, toSend, ledger);
  console.log(
    `\n${report.created} created, ${report.duplicates} already in YNAB, ` +
      `${report.failed.length} failed`,
  );
  for (const failure of report.failed) {
    console.error(`  line ${failure.line}: ${failure.message}`);
  }
  if (report.failed.length > 0) {
    process.exitCode = 1;
  }
}

/// Watches `inbox/` and imports whatever lands there. Files are moved to
/// `processed/` only after a successful send, and to `failed/` with a sidecar
/// when anything went wrong - so the folder itself tells you what still needs
/// attention.
async function runWatch(args: string[]): Promise<void> {
  const config = loadConfig();
  const commit = args.includes("--commit") || !config.dryRun;
  const ledger = new Ledger();
  const client = new YnabClient(config.token);

  // Printed before the watcher starts, because the startup sweep runs inside
  // watchInbox() and would otherwise log before this line.
  console.log(
    `Watching ${INBOX_DIRECTORY}/ (${commit ? "commit" : "dry run"}). Ctrl+C to stop.`,
  );

  const watcher = watchInbox({
    onFile: async (file) => {
      await importWatchedFile(file, config, client, ledger, commit);
    },
    onError: (file, error) => {
      // Redact the whole line, not just the prefix: Node embeds the path in its
      // own message ("open 'inbox/...'"), which would leak the account number.
      console.error(redactAccountNumbers(`${file}: ${errorMessage(error)}`));
    },
  });

  await watcher.ready;
}

async function importWatchedFile(
  file: string,
  config: Config,
  client: YnabClient,
  ledger: Ledger,
  commit: boolean,
): Promise<void> {
  const plan = buildPlan(file, config.accountId);

  // Same rule as `import`: a file with an unreadable row is not half-sent.
  if (plan.errors.length > 0) {
    const moved = quarantineFile(
      file,
      new Error(describeRowErrors(plan.errors)),
    );
    console.error(
      redactAccountNumbers(
        `${basename(file)}: ${plan.errors.length} parse error(s) -> ${moved}`,
      ),
    );
    return;
  }

  const { toSend: newToLedger, alreadyImported } = splitByLedger(plan, ledger);
  const { toSend, alreadyThere } = await compareWithBudget(
    newToLedger,
    client,
    config,
  );

  const summary =
    `${toSend.send.length} to import, ${alreadyImported.length} already imported, ` +
    `${alreadyThere.length} already in YNAB, ${plan.skipped.length} skipped`;

  if (!commit) {
    console.log(
      redactAccountNumbers(
        `${basename(file)}: ${summary} (dry run, left in inbox/)`,
      ),
    );
    return;
  }

  const report = await sendPlan(client, config.budgetId, toSend, ledger);

  if (report.failed.length > 0) {
    const reason = report.failed
      .map((failure) => `line ${failure.line}: ${failure.message}`)
      .join("; ");
    const moved = quarantineFile(file, new Error(reason));
    console.error(
      redactAccountNumbers(
        `${basename(file)}: ${report.failed.length} failed -> ${moved}`,
      ),
    );
    return;
  }

  const archived = archiveFile(file);
  // Ledger hits, ids already in the budget and 409s all mean the same thing:
  // YNAB has it. The user cares about the total, not which net caught it.
  const alreadyKnown =
    alreadyImported.length + alreadyThere.length + report.duplicates;
  console.log(
    redactAccountNumbers(
      `${basename(file)}: ${report.created} created, ` +
        `${alreadyKnown} already in YNAB, ${plan.skipped.length} skipped -> ${archived}`,
    ),
  );
}

/// Drops the rows the budget already holds, so nothing is sent twice.
///
/// One read, and only when there is still something to send: a file whose rows
/// are all in the ledger costs no request at all. The window starts at the
/// earliest row, which is all `since_date` offers - a transaction dated after
/// the statement cannot share an `import_id` with one of its rows.
async function compareWithBudget(
  plan: ImportPlan,
  client: YnabClient,
  config: Config,
): Promise<{ toSend: ImportPlan; alreadyThere: PlannedRow[] }> {
  const since = earliestDate(plan);
  if (since === undefined) {
    return { toSend: plan, alreadyThere: [] };
  }

  const existing = await client.getTransactions(
    config.budgetId,
    config.accountId,
    since,
  );
  return splitByExisting(plan, budgetImportIds(existing));
}

function describeRowErrors(errors: RowError[]): string {
  return errors
    .map((error) => `line ${error.line}: ${error.message}`)
    .join("; ");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function printTable(headers: string[], rows: string[][]): void {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => row[column]?.length ?? 0)),
  );
  const render = (cells: string[]) =>
    "  " + cells.map((cell, i) => cell.padEnd(widths[i])).join("  ");

  console.log(render(headers));
  console.log("  " + widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(render(row));
}

/// YNAB amounts are milliunits: 1000 = 1.00 of the budget currency.
function formatMilliunits(amount: number, budget: BudgetSummary): string {
  const isoCode = budget.currency_format.iso_code;
  try {
    return new Intl.NumberFormat("fi-FI", {
      style: "currency",
      currency: isoCode,
    }).format(amount / 1000);
  } catch {
    return `${(amount / 1000).toFixed(2)} ${isoCode}`;
  }
}

function formatEuros(amount: number): string {
  return new Intl.NumberFormat("fi-FI", {
    style: "currency",
    currency: "EUR",
  }).format(amount);
}

main().catch((error: unknown) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
