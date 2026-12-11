/// Bank -> YNAB mapping.
///
/// Pure: no env, no network, no file system, so it is testable without a loaded
/// config. The account id is passed in instead of being read from `.env`.
///
/// Money changes unit at this boundary. `BankTransaction.amount` is euros,
/// `NewTransaction.amount` is YNAB milliunits (euros x1000, integer, outflow
/// negative). Never keep both in one variable.

import type { BankTransaction } from "./danske.js";
import type { NewTransaction } from "./types.js";

/// YNAB rejects longer import ids.
export const IMPORT_ID_MAX_LENGTH = 36;

/// Euros -> milliunits.
///
/// Rounded because 12.34 * 1000 is 12339.999999999998 in binary floating point
/// and YNAB only accepts integers.
export function toMilliunits(euros: number): number {
  return Math.round(euros * 1000);
}

/// Maps a batch, numbering rows that share a date and an amount.
///
/// Two real transactions can be identical (three beers, same day, same price).
/// They need different import ids, otherwise YNAB treats the second as a
/// duplicate of the first and drops it without reporting anything. The counter
/// is keyed on (date, amount) alone because that is how YNAB's own importer
/// numbers rows - the payee plays no part.
export function mapTransactions(
  transactions: readonly BankTransaction[],
  accountId: string,
): NewTransaction[] {
  const seen = new Map<string, number>();

  return transactions.map((transaction) => {
    const key = counterKey(transaction);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    return mapTransaction(transaction, accountId, occurrence);
  });
}

/// Maps one row. `occurrence` disambiguates rows sharing a date and an amount.
export function mapTransaction(
  transaction: BankTransaction,
  accountId: string,
  occurrence = 1,
): NewTransaction {
  return {
    account_id: accountId,
    date: transaction.date,
    amount: toMilliunits(transaction.amount),
    payee_name: transaction.payee || undefined,
    // Cleared and unapproved on purpose: importing is the bank's statement of
    // fact, approving is the user's. YNAB matches a manual uncleared entry to
    // an imported cleared one, so ours has to look the same.
    cleared: "cleared",
    approved: false,
    import_id: buildImportId(transaction, occurrence),
  };
}

/// YNAB's own dedupe key, e.g. `YNAB:-4500:2024-02-21:1`.
///
/// Deliberately the same string YNAB's web importer writes, so a statement
/// imported by either path collides on the id and YNAB refuses the second copy.
/// Built from content, never from the line number, so a re-export produces the
/// same id; the occurrence counter carries the part that is genuinely repeated.
export function buildImportId(
  transaction: BankTransaction,
  occurrence = 1,
): string {
  const amount = toMilliunits(transaction.amount);
  const id = `YNAB:${amount}:${transaction.date}:${occurrence}`;

  if (id.length > IMPORT_ID_MAX_LENGTH) {
    throw new Error(
      `import_id would be ${id.length} characters, YNAB allows ` +
        `${IMPORT_ID_MAX_LENGTH}: "${id}"`,
    );
  }
  return id;
}

/// What YNAB counts as one repeatable row: the same amount on the same day.
function counterKey(transaction: BankTransaction): string {
  return [transaction.date, toMilliunits(transaction.amount)].join("\u0000");
}
