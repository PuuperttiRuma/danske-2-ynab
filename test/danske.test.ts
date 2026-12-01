import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CsvFormatError,
  decodeCsv,
  parseAmount,
  parseDanskeCsv,
  parseDate,
  skipReason,
} from "../src/danske.js";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

describe("decodeCsv", () => {
  it("decodes the ISO-8859-1 export", () => {
    const text = decodeCsv(fixture("danske-latin1.csv"));
    expect(text).toContain("Määrä");
    expect(text).not.toContain("\uFFFD");
  });

  it("decodes UTF-8 with a BOM", () => {
    const text = decodeCsv(fixture("danske-utf8-bom.csv"));
    expect(text.startsWith("\uFEFF")).toBe(false);
    expect(text).toContain("Määrä");
  });

  it("produces the same transactions from both encodings", () => {
    const latin1 = parseDanskeCsv(decodeCsv(fixture("danske-latin1.csv")));
    const utf8 = parseDanskeCsv(decodeCsv(fixture("danske-utf8-bom.csv")));
    expect(utf8.transactions).toEqual(latin1.transactions);
  });
});

describe("parseDanskeCsv", () => {
  it("parses every row of the anonymized statement", () => {
    const { transactions, errors } = parseDanskeCsv(
      decodeCsv(fixture("danske-latin1.csv")),
    );

    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(101);
    expect(transactions[0]).toMatchObject({
      line: 2,
      date: "2024-02-21",
      status: "Toteutunut",
    });
    expect(
      transactions.every((tx) => /^\d{4}-\d{2}-\d{2}$/.test(tx.date)),
    ).toBe(true);
  });

  it("keeps the pending and reservation rows, so nothing disappears", () => {
    const { transactions } = parseDanskeCsv(
      decodeCsv(fixture("danske-latin1.csv")),
    );

    const pending = transactions.filter((tx) => tx.status === "Odottaa");
    const reservations = transactions.filter((tx) => tx.payee === "Varaus");

    expect(pending).toHaveLength(2);
    expect(reservations.length).toBeGreaterThan(0);
    expect(pending.every((tx) => skipReason(tx) === "pending")).toBe(true);
    expect(reservations.every((tx) => skipReason(tx) !== undefined)).toBe(true);
  });

  it("handles quoted semicolons, thousands separators and empty balances", () => {
    const { transactions, errors } = parseDanskeCsv(
      decodeCsv(fixture("danske-edge-cases.csv")),
    );

    expect(errors).toEqual([]);
    expect(transactions.map((tx) => tx.payee)).toEqual([
      "K-Market; Kamppi",
      "Varaus",
      "Kioski",
    ]);
    expect(transactions[0].amount).toBe(-12.5);
    expect(transactions[0].balance).toBe(1234.56);
    expect(transactions[1].balance).toBeNull();
    expect(transactions[2].amount).toBe(1000);
    expect(skipReason(transactions[2])).toBe("pending");
  });

  it("reports bad rows with their line number instead of throwing", () => {
    const { transactions, errors } = parseDanskeCsv(
      decodeCsv(fixture("danske-broken-rows.csv")),
    );

    expect(transactions).toHaveLength(0);
    expect(errors.map((error) => error.line)).toEqual([2, 3]);
    expect(errors[0].message).toContain("invalid date");
    expect(errors[1].message).toContain("expected 8 fields, got 7");
  });

  it("rejects a file with the wrong header", () => {
    expect(() =>
      parseDanskeCsv('"Date";"Amount"\n"2024-01-01";"1,00"'),
    ).toThrow(CsvFormatError);
  });

  it("rejects an empty file", () => {
    expect(() => parseDanskeCsv("")).toThrow(CsvFormatError);
  });
});

describe("parseAmount", () => {
  it("parses Finnish decimal and thousands separators", () => {
    expect(parseAmount("-12,50")).toBe(-12.5);
    expect(parseAmount("1 234,56")).toBe(1234.56);
    expect(parseAmount("1\u00a0234,56")).toBe(1234.56);
    expect(parseAmount("9 999,99")).toBe(9999.99);
    expect(parseAmount("0,00")).toBe(0);
  });

  it("rejects empty and non-numeric values", () => {
    expect(() => parseAmount("")).toThrow("missing amount");
    expect(() => parseAmount("abc")).toThrow("not a number");
    expect(() => parseAmount("1.234,56")).toThrow("not a number");
  });
});

describe("parseDate", () => {
  it("converts dd.mm.yyyy to ISO", () => {
    expect(parseDate("21.02.2024")).toBe("2024-02-21");
    expect(parseDate("1.1.2024")).toBe("2024-01-01");
  });

  it("rejects impossible dates", () => {
    expect(() => parseDate("32.02.2024")).toThrow("invalid date");
    expect(() => parseDate("2024-02-21")).toThrow("expected dd.mm.yyyy");
  });
});

describe("skipReason", () => {
  it("flags pending and reservation rows only", () => {
    const base = {
      line: 2,
      date: "2024-01-01",
      category: "",
      subcategory: "",
      payee: "K-Market",
      amount: -1,
      balance: null,
      status: "Toteutunut",
      checked: "Ei",
    };

    expect(skipReason(base)).toBeUndefined();
    expect(skipReason({ ...base, status: "Odottaa" })).toBe("pending");
    expect(skipReason({ ...base, payee: "varaus" })).toBe("reservation");
  });
});
