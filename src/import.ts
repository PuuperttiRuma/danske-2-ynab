/// Orchestration: parse -> map -> send.
///
/// `buildPlan` is pure apart from reading one file, and never touches the
/// network. `sendPlan` is the only function in the project that writes to YNAB.

import { readFileSync } from "node:fs";
import { decodeCsv, parseDanskeCsv, skipReason } from "./danske.js";
import type { BankTransaction, RowError } from "./danske.js";
import { mapTransactions } from "./map.js";
import type { NewTransaction } from "./types.js";
import { YnabError } from "./ynab.js";
import type { YnabClient } from "./ynab.js";

export interface SkippedRow {
  source: BankTransaction;
  reason: string;
}

export interface ImportPlan {
  /// Pairs every YNAB transaction with the bank row it came from, so errors can
  /// always be reported against a line number.
  send: Array<{ source: BankTransaction; transaction: NewTransaction }>;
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
  const { transactions, errors } = parseDanskeCsv(
    decodeCsv(readFileSync(file)),
  );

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

/// Sends a plan, one transaction at a time, and reports per row.
///
/// Sequential on purpose: YNAB rate-limits per token, and a failure has to be
/// attributable to a line. A 409 is not a failure - it means YNAB already has
/// this `import_id`, which is the server-side dedupe doing its job.
export async function sendPlan(
  client: YnabClient,
  budgetId: string,
  plan: ImportPlan,
): Promise<SendReport> {
  const report: SendReport = { created: 0, duplicates: 0, failed: [] };

  for (const { source, transaction } of plan.send) {
    try {
      await client.createTransaction(budgetId, transaction);
      report.created++;
    } catch (error) {
      if (error instanceof YnabError && error.status === 409) {
        report.duplicates++;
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
