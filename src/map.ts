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

/// Maps a batch, numbering rows that are indistinguishable from an earlier row.
///
/// Two real transactions can be identical (two coffees, same day, same price).
/// They need different import ids, otherwise YNAB treats the second as a
/// duplicate of the first and drops it without reporting anything.
export function mapTransactions(
  transactions: readonly BankTransaction[],
  accountId: string,
): NewTransaction[] {
  const seen = new Map<string, number>();

  return transactions.map((transaction) => {
    const key = identityKey(transaction);
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return mapTransaction(transaction, accountId, occurrence);
  });
}

/// Maps one row. `occurrence` disambiguates identical rows in the same batch.
export function mapTransaction(
  transaction: BankTransaction,
  accountId: string,
  occurrence = 0,
): NewTransaction {
  return {
    account_id: accountId,
    date: transaction.date,
    amount: toMilliunits(transaction.amount),
    payee_name: transaction.payee || undefined,
    // Uncleared and unapproved on purpose: the final say stays in YNAB.
    cleared: "uncleared",
    approved: false,
    import_id: buildImportId(transaction, occurrence),
  };
}

/// YNAB's dedupe key, e.g. `dnk:20240221:-4500:1z141z3:0`.
///
/// Built from the transaction's content, never from its line number: the same
/// transaction sits at a different line in every export but has to produce the
/// same id forever, or it would be imported again.
///
/// The payee is shortened to a hash because the id is capped at 36 characters.
export function buildImportId(
  transaction: BankTransaction,
  occurrence = 0,
): string {
  const date = transaction.date.replace(/-/g, "");
  const amount = toMilliunits(transaction.amount);
  const payee = payeeHash(transaction.payee);
  const id = `dnk:${date}:${amount}:${payee}:${occurrence}`;

  if (id.length > IMPORT_ID_MAX_LENGTH) {
    throw new Error(
      `import_id would be ${id.length} characters, YNAB allows ` +
        `${IMPORT_ID_MAX_LENGTH}: "${id}"`,
    );
  }
  return id;
}

/// What makes two rows indistinguishable to a human reading the statement.
function identityKey(transaction: BankTransaction): string {
  return [
    transaction.date,
    toMilliunits(transaction.amount),
    transaction.payee,
  ].join("\u0000");
}

/// FNV-1a in base36. Only has to be stable and short, not cryptographic.
function payeeHash(payee: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < payee.length; index++) {
    hash ^= payee.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}
