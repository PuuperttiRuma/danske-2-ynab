import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { loadToken } from "./config.js";
import { decodeCsv, parseDanskeCsv, skipReason } from "./danske.js";
import type { BudgetSummary } from "./types.js";
import { YnabClient } from "./ynab.js";

const USAGE = `danske-2-ynab

Usage:
  npm run budgets          List budgets and accounts with their ids
  npm run parse -- FILE    Parse a Danske CSV without touching YNAB
  npm run watch            Watch inbox/ for new CSV files            (M4)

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
    case "watch":
      console.log(`"watch" is not implemented yet. See docs/ROADMAP.md.`);
      process.exitCode = 1;
      return;
    default:
      console.log(USAGE);
      if (command) process.exitCode = 1;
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
    `\n${basename(file)}: ${transactions.length} rows, ` +
      `${transactions.length - skipped} to import, ${skipped} skipped, ` +
      `${errors.length} error(s)`,
  );

  for (const error of errors) {
    console.error(`  line ${error.line}: ${error.message}`);
  }
  if (errors.length > 0) process.exitCode = 1;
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
