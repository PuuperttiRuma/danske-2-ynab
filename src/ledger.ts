/// Append-only record of everything this tool has sent to YNAB.
///
/// Two jobs: it lets a re-run skip transactions without calling the API at all,
/// and it is a readable audit trail of what happened when. YNAB's own
/// `import_id` dedupe is the second net - this is the first.
///
/// Keyed by `import_id` only, which is unique within a budget. Enough while the
/// tool targets one budget and one account (FR-15 defers anything fancier).

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export const LEDGER_PATH = "logs/imported.jsonl";

export interface LedgerEntry {
  import_id: string;
  /// The YNAB transaction id, when the API gave us one.
  ynab_id?: string;
  date: string;
  /// Milliunits, same unit as the API payload.
  amount: number;
  payee: string;
  budget_id: string;
  account_id: string;
  /// ISO timestamp of the moment it was sent.
  imported_at: string;
}

export class LedgerError extends Error {}

export class Ledger {
  private readonly ids: Set<string>;

  constructor(private readonly file: string = LEDGER_PATH) {
    this.ids = new Set(readEntries(file).map((entry) => entry.import_id));
  }

  get path(): string {
    return this.file;
  }

  has(importId: string): boolean {
    return this.ids.has(importId);
  }

  get size(): number {
    return this.ids.size;
  }

  /// Appends one line and remembers it. Called per transaction, not per run, so
  /// a crash halfway through cannot lose track of what was already sent.
  record(entry: LedgerEntry): void {
    mkdirSync(dirname(this.path), { recursive: true });
    appendFileSync(this.path, `${JSON.stringify(entry)}\n`);
    this.ids.add(entry.import_id);
  }
}

/// A corrupt line is fatal on purpose: if the ledger cannot be trusted then the
/// dedupe cannot either, and ignoring the line would risk duplicate imports.
function readEntries(path: string): LedgerEntry[] {
  if (!existsSync(path)) {
    return [];
  }

  const entries: LedgerEntry[] = [];
  const lines = readFileSync(path, "utf8").split("\n");

  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") {
      continue;
    }
    try {
      entries.push(JSON.parse(line) as LedgerEntry);
    } catch {
      throw new LedgerError(
        `${path}: line ${index + 1} is not valid JSON. ` +
          "Fix or remove it before importing again.",
      );
    }
  }
  return entries;
}
