/// Orchestration: parse -> map -> send.
///
/// `buildPlan` is pure apart from reading one file, and never touches the
/// network. `sendPlan` is the only function in the project that writes to YNAB.

import { readFileSync } from "node:fs";
import {
  CsvFormatError,
  decodeCsv,
  parseDanskeCsv,
  skipReason,
} from "./danske.js";
import type { BankTransaction, ParseResult, RowError } from "./danske.js";
import { mapTransactions } from "./map.js";
import type { Ledger } from "./ledger.js";
import type { NewTransaction, YnabTransaction } from "./types.js";
import { YnabError } from "./ynab.js";
import type { YnabClient } from "./ynab.js";

export interface SkippedRow {
  source: BankTransaction;
  reason: string;
}

/// One bank row and the YNAB transaction it maps to.
export type PlannedRow = {
  source: BankTransaction;
  transaction: NewTransaction;
};

export interface ImportPlan {
  /// Pairs every YNAB transaction with the bank row it came from, so errors can
  /// always be reported against a line number.
  send: PlannedRow[];
  skipped: SkippedRow[];
  /// Rows the parser could not read. Never dropped, never guessed at.
  errors: RowError[];
}

export interface SendReport {
  created: number;
  duplicates: number;
  failed: Array<{ line: number; message: string }>;
}

/// Reads a CSV and decides exactly what would be sent. No network.
export function buildPlan(file: string, accountId: string): ImportPlan {
  const { transactions, errors } = parseReported(readFileSync(file));

  const skipped: SkippedRow[] = [];
  const importable: BankTransaction[] = [];

  for (const transaction of transactions) {
    const reason = skipReason(transaction);
    if (reason) {
      skipped.push({ source: transaction, reason });
    } else {
      importable.push(transaction);
    }
  }

  const mapped = mapTransactions(importable, accountId);
  return {
    send: importable.map((source, index) => ({
      source,
      transaction: mapped[index]!,
    })),
    skipped,
    errors,
  };
}

/// Whole-file problems (a wrong header, an empty file) are reported as plan
/// errors rather than thrown: callers then have one path - refuse to send and
/// say why - so the watcher quarantines the file instead of retrying a file it
/// can never read, every time it restarts.
function parseReported(buffer: Buffer): ParseResult {
  try {
    return parseDanskeCsv(decodeCsv(buffer));
  } catch (error) {
    if (error instanceof CsvFormatError) {
      return {
        transactions: [],
        errors: [{ line: 1, message: error.message, raw: "" }],
      };
    }
    throw error;
  }
}

/// Splits a plan into what still has to be sent and what the ledger already
/// knows about. This is the half of the dedupe that costs no API call.
export function splitByLedger(
  plan: ImportPlan,
  ledger: Ledger,
): {
  toSend: ImportPlan;
  alreadyImported: PlannedRow[];
} {
  const alreadyImported = plan.send.filter(({ transaction }) =>
    ledger.has(transaction.import_id!),
  );
  const toSend = plan.send.filter(
    ({ transaction }) => !ledger.has(transaction.import_id!),
  );

  return { toSend: { ...plan, send: toSend }, alreadyImported };
}

/// The `import_id`s already in the budget, as a set.
///
/// Anything a human typed has `import_id: null` and cannot collide with ours;
/// deleted rows are ignored even though the API already filters them out.
export function budgetImportIds(
  transactions: readonly YnabTransaction[],
): Set<string> {
  const ids = new Set<string>();
  for (const transaction of transactions) {
    if (!transaction.deleted && transaction.import_id) {
      ids.add(transaction.import_id);
    }
  }
  return ids;
}

/// The other half of the dedupe: rows whose id the budget already contains.
///
/// This is what catches a statement YNAB's own web importer has already taken in.
/// It compares the id only - no payees, no dates, no guessing.
export function splitByExisting(
  plan: ImportPlan,
  existingIds: ReadonlySet<string>,
): {
  toSend: ImportPlan;
  alreadyThere: PlannedRow[];
} {
  const alreadyThere = plan.send.filter(({ transaction }) =>
    existingIds.has(transaction.import_id!),
  );
  const toSend = plan.send.filter(
    ({ transaction }) => !existingIds.has(transaction.import_id!),
  );

  return { toSend: { ...plan, send: toSend }, alreadyThere };
}

/// The earliest date a plan would send, which is the `since_date` to read from.
/// Returns undefined for an empty plan, so the caller can skip the request.
export function earliestDate(plan: ImportPlan): string | undefined {
  let earliest: string | undefined;
  for (const { source } of plan.send) {
    if (earliest === undefined || source.date < earliest) {
      earliest = source.date;
    }
  }
  return earliest;
}

/// Drops the rows the budget already holds, so nothing is sent twice.
///
/// One read, and only when there is still something to send: a file whose rows
/// are all in the ledger costs no request at all. The window starts at the
/// earliest row, which is all `since_date` offers - a transaction dated after
/// the statement cannot share an `import_id` with one of its rows.
export async function compareWithBudget(
  plan: ImportPlan,
  client: YnabClient,
  budgetId: string,
  accountId: string,
): Promise<{ toSend: ImportPlan; alreadyThere: PlannedRow[] }> {
  const since = earliestDate(plan);
  if (since === undefined) {
    return { toSend: plan, alreadyThere: [] };
  }

  const existing = await client.getTransactions(budgetId, accountId, since);
  return splitByExisting(plan, budgetImportIds(existing));
}

/// Sends a plan, one transaction at a time, and reports per row.
///
/// Sequential on purpose: YNAB rate-limits per token, and a failure has to be
/// attributable to a line. A 409 is not a failure - it means YNAB already has
/// this `import_id`, which is the server-side dedupe doing its job.
///
/// Every success is written to the ledger immediately, so a crash halfway
/// through leaves an accurate record of what went out.
export async function sendPlan(
  client: YnabClient,
  budgetId: string,
  plan: ImportPlan,
  ledger: Ledger,
): Promise<SendReport> {
  const report: SendReport = { created: 0, duplicates: 0, failed: [] };

  for (const { source, transaction } of plan.send) {
    try {
      const created = await client.createTransaction(budgetId, transaction);
      report.created++;
      ledger.record({
        import_id: transaction.import_id!,
        ynab_id: created.id,
        date: transaction.date,
        amount: transaction.amount,
        payee: transaction.payee_name ?? "",
        budget_id: budgetId,
        account_id: transaction.account_id,
        imported_at: new Date().toISOString(),
      });
    } catch (error) {
      if (error instanceof YnabError && error.status === 409) {
        report.duplicates++;
        // YNAB already has it, so the ledger should too - otherwise every later
        // run keeps asking, and keeps getting 409.
        ledger.record({
          import_id: transaction.import_id!,
          date: transaction.date,
          amount: transaction.amount,
          payee: transaction.payee_name ?? "",
          budget_id: budgetId,
          account_id: transaction.account_id,
          imported_at: new Date().toISOString(),
        });
        continue;
      }
      report.failed.push({
        line: source.line,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return report;
}
