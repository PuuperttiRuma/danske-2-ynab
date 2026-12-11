import { describe, expect, it } from "vitest";
import type { BankTransaction } from "../src/danske.js";
import {
  IMPORT_ID_MAX_LENGTH,
  buildImportId,
  mapTransaction,
  mapTransactions,
  toMilliunits,
} from "../src/map.js";

const ACCOUNT = "account-uuid";

/// A settled card purchase: money out, so the amount is negative.
function bankTransaction(
  overrides: Partial<BankTransaction> = {},
): BankTransaction {
  return {
    line: 2,
    date: "2024-02-21",
    category: "Ruoka",
    subcategory: "Kauppa",
    payee: "K-Citymarket",
    amount: -12.34,
    balance: null,
    status: "Toteutunut",
    checked: "",
    ...overrides,
  };
}

describe("toMilliunits", () => {
  it("multiplies euros by 1000", () => {
    expect(toMilliunits(12.34)).toBe(12340);
    expect(toMilliunits(-5.5)).toBe(-5500);
    expect(toMilliunits(0)).toBe(0);
  });

  it("rounds instead of truncating float noise", () => {
    expect(toMilliunits(12.34)).toBe(12340);
    expect(toMilliunits(-0.01)).toBe(-10);
    expect(toMilliunits(1234.56)).toBe(1234560);
    expect(Number.isInteger(toMilliunits(0.07))).toBe(true);
  });

  it("keeps the sign: outflow stays negative", () => {
    expect(toMilliunits(-12.34)).toBeLessThan(0);
    expect(toMilliunits(12.34)).toBeGreaterThan(0);
  });
});

describe("mapTransaction", () => {
  it("fills the fields YNAB needs", () => {
    expect(mapTransaction(bankTransaction(), ACCOUNT)).toEqual({
      account_id: ACCOUNT,
      date: "2024-02-21",
      amount: -12340,
      payee_name: "K-Citymarket",
      cleared: "cleared",
      approved: false,
      import_id: "YNAB:-12340:2024-02-21:1",
    });
  });

  it("leaves the payee undefined when the bank sent none", () => {
    expect(
      mapTransaction(bankTransaction({ payee: "" }), ACCOUNT).payee_name,
    ).toBeUndefined();
  });

  it("is cleared and unapproved, exactly like the web importer's output", () => {
    const mapped = mapTransaction(bankTransaction(), ACCOUNT);
    expect(mapped.cleared).toBe("cleared");
    expect(mapped.approved).toBe(false);
  });

  it("sets no memo, leaving categorisation to YNAB", () => {
    const mapped = mapTransaction(bankTransaction(), ACCOUNT);
    expect(mapped.memo).toBeUndefined();
    expect("memo" in mapped).toBe(false);
  });

  it("never emits a fractional amount", () => {
    expect(
      Number.isInteger(mapTransaction(bankTransaction(), ACCOUNT).amount),
    ).toBe(true);
  });
});

describe("buildImportId", () => {
  it("is byte-identical to what YNAB's web importer writes", () => {
    expect(buildImportId(bankTransaction())).toBe("YNAB:-12340:2024-02-21:1");
    expect(buildImportId(bankTransaction()).length).toBeLessThanOrEqual(
      IMPORT_ID_MAX_LENGTH,
    );
  });

  it("does not depend on the line number, so a re-export keeps the id", () => {
    expect(buildImportId(bankTransaction({ line: 2 }))).toBe(
      buildImportId(bankTransaction({ line: 99 })),
    );
  });

  it("differs for a different amount", () => {
    expect(buildImportId(bankTransaction({ amount: -12.34 }))).not.toBe(
      buildImportId(bankTransaction({ amount: -12.35 })),
    );
  });

  it("ignores the payee, because YNAB's counter does", () => {
    expect(buildImportId(bankTransaction({ payee: "K-Citymarket" }))).toBe(
      buildImportId(bankTransaction({ payee: "Prisma" })),
    );
  });

  it("differs for a different date", () => {
    expect(buildImportId(bankTransaction({ date: "2024-02-21" }))).not.toBe(
      buildImportId(bankTransaction({ date: "2024-02-22" })),
    );
  });
});

describe("mapTransactions", () => {
  it("gives identical rows different ids", () => {
    const coffee = bankTransaction({
      payee: "Cafe",
      amount: -4.5,
      category: "Kahvi",
      subcategory: "",
    });

    const [first, second] = mapTransactions([coffee, coffee], ACCOUNT);

    expect(first!.import_id).toBe("YNAB:-4500:2024-02-21:1");
    expect(second!.import_id).toBe("YNAB:-4500:2024-02-21:2");
  });

  it("counts a different payee on the same amount, as YNAB does", () => {
    const a = bankTransaction({ payee: "Cafe", amount: -4.5 });
    const b = bankTransaction({ payee: "Bakery", amount: -4.5 });
    const aAgain = bankTransaction({ payee: "Cafe", amount: -4.5 });

    const mapped = mapTransactions([a, b, aAgain], ACCOUNT);

    expect(mapped.map((tx) => tx.import_id)).toEqual([
      "YNAB:-4500:2024-02-21:1",
      "YNAB:-4500:2024-02-21:2",
      "YNAB:-4500:2024-02-21:3",
    ]);
  });

  it("gives the three identical Bar Baari rows :1 :2 :3", () => {
    const beer = bankTransaction({
      date: "2024-02-16",
      payee: "Bar Baari",
      amount: -6,
    });

    expect(
      mapTransactions([beer, beer, beer], ACCOUNT).map((tx) => tx.import_id),
    ).toEqual([
      "YNAB:-6000:2024-02-16:1",
      "YNAB:-6000:2024-02-16:2",
      "YNAB:-6000:2024-02-16:3",
    ]);
  });

  it("is stable: mapping the same batch twice gives the same ids", () => {
    const batch = [
      bankTransaction(),
      bankTransaction({ amount: -4.5, payee: "Cafe" }),
      bankTransaction({ amount: -4.5, payee: "Cafe" }),
    ];

    expect(mapTransactions(batch, ACCOUNT)).toEqual(
      mapTransactions(batch, ACCOUNT),
    );
  });

  it("keeps one YNAB transaction per bank row", () => {
    const batch = [
      bankTransaction(),
      bankTransaction({ line: 3, amount: -4.5 }),
      bankTransaction({ line: 4, amount: 1200, payee: "Palkka" }),
    ];

    expect(mapTransactions(batch, ACCOUNT)).toHaveLength(batch.length);
  });

  it("maps an empty batch to an empty list", () => {
    expect(mapTransactions([], ACCOUNT)).toEqual([]);
  });
});
