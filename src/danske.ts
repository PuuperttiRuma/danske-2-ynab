/// Parser for Danske Bank (Finland) statement exports.
///
/// Format (ISO-8859-1 or UTF-8, `;` separated, every field quoted):
///   "Pvm";"Luokka";"Alaluokka";"Saaja/Maksaja";"Määrä";"Saldo";"Tila";"Tarkastus"
///
/// Everything in this module is pure: no file system, no network.

export const EXPECTED_HEADER = [
  "Pvm",
  "Luokka",
  "Alaluokka",
  "Saaja/Maksaja",
  "Määrä",
  "Saldo",
  "Tila",
  "Tarkastus",
] as const;

export interface BankTransaction {
  /// 1-based line number in the source file, for error reporting.
  line: number;
  /// ISO yyyy-mm-dd.
  date: string;
  category: string;
  subcategory: string;
  payee: string;
  /// Euros, signed. Negative is money out.
  amount: number;
  /// Euros, signed, or null when the bank left it empty.
  balance: number | null;
  /// "Toteutunut" (settled), "Odottaa" (pending), ...
  status: string;
  checked: string;
}

export interface RowError {
  line: number;
  message: string;
  raw: string;
}

export interface ParseResult {
  transactions: BankTransaction[];
  errors: RowError[];
}

export class CsvFormatError extends Error {}

/// Bytes -> text. Danske exports are usually ISO-8859-1 but UTF-8 shows up too.
export function decodeCsv(buffer: Buffer): string {
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString("utf8");
  }
  const utf8 = buffer.toString("utf8");
  return utf8.includes("\uFFFD") ? buffer.toString("latin1") : utf8;
}

/// Parses a whole file. Row-level problems are collected, never thrown, so a
/// single bad line cannot silently disappear and cannot kill the other rows.
export function parseDanskeCsv(text: string): ParseResult {
  const lines = text.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line.trim() !== "");
  if (headerIndex === -1) {
    throw new CsvFormatError("File is empty.");
  }

  const header = splitCsvLine(lines[headerIndex]).map((field) => field.trim());
  if (!isExpectedHeader(header)) {
    throw new CsvFormatError(
      `Unexpected header: ${header.join(";")}. Expected: ${EXPECTED_HEADER.join(";")}.`,
    );
  }

  const transactions: BankTransaction[] = [];
  const errors: RowError[] = [];

  for (let index = headerIndex + 1; index < lines.length; index++) {
    const raw = lines[index];
    if (raw.trim() === "") {
      continue;
    }
    const line = index + 1;
    const fields = splitCsvLine(raw).map((field) => field.trim());

    if (fields.length !== EXPECTED_HEADER.length) {
      errors.push({
        line,
        message: `expected ${EXPECTED_HEADER.length} fields, got ${fields.length}`,
        raw,
      });
      continue;
    }

    const [
      date,
      category,
      subcategory,
      payee,
      amount,
      balance,
      status,
      checked,
    ] = fields;

    try {
      transactions.push({
        line,
        date: parseDate(date),
        category,
        subcategory,
        payee,
        amount: parseAmount(amount),
        balance: balance === "" ? null : parseAmount(balance),
        status,
        checked,
      });
    } catch (error) {
      errors.push({
        line,
        message: error instanceof Error ? error.message : String(error),
        raw,
      });
    }
  }

  return { transactions, errors };
}

/// Splits one line, honouring quotes and doubled quotes ("a;b" stays one field).
function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ";") {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

function isExpectedHeader(header: string[]): boolean {
  return (
    header.length === EXPECTED_HEADER.length &&
    header.every((field, index) => field === EXPECTED_HEADER[index])
  );
}

/// "1 234,56" -> 1234.56. Space or non-breaking space is the thousands
/// separator, comma is the decimal separator.
export function parseAmount(value: string): number {
  const cleaned = value.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (cleaned === "") {
    throw new Error("missing amount");
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`not a number: "${value}"`);
  }
  return Number.parseFloat(cleaned);
}

/// "21.02.2024" -> "2024-02-21". Rejects impossible dates like 32.02.
export function parseDate(value: string): string {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  if (!match) {
    throw new Error(`expected dd.mm.yyyy, got "${value}"`);
  }

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) {
    throw new Error(`invalid date: "${value}"`);
  }
  return date.toISOString().slice(0, 10);
}

export type SkipReason = "pending" | "reservation";

/// Transactions that must not be imported yet. The bank re-sends them later
/// (with the settlement date), which would otherwise create duplicates.
export function skipReason(
  transaction: BankTransaction,
): SkipReason | undefined {
  if (transaction.status.toLowerCase() === "odottaa") {
    return "pending";
  }
  if (transaction.payee.toLowerCase() === "varaus") {
    return "reservation";
  }
  return undefined;
}
