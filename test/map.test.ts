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
      cleared: "uncleared",
      approved: false,
      import_id: expect.stringMatching(/^dnk:\d{8}:-12340:[a-z0-9]+:0$/),
    });
  });

  it("leaves the payee undefined when the bank sent none", () => {
    expect(
      mapTransaction(bankTransaction({ payee: "" }), ACCOUNT).payee_name,
    ).toBeUndefined();
  });

  it("is uncleared and unapproved, so nothing is confirmed behind my back", () => {
    const mapped = mapTransaction(bankTransaction(), ACCOUNT);
    expect(mapped.cleared).toBe("uncleared");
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
  it("is readable and fits YNAB's limit", () => {
    const id = buildImportId(bankTransaction());
    expect(id).toMatch(/^dnk:20240221:-12340:[a-z0-9]+:0$/);
    expect(id.length).toBeLessThanOrEqual(IMPORT_ID_MAX_LENGTH);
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

  it("differs for a different payee on the same day and amount", () => {
    expect(buildImportId(bankTransaction({ payee: "K-Citymarket" }))).not.toBe(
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

    expect(first!.import_id).not.toBe(second!.import_id);
    expect(first!.import_id).toMatch(/:0$/);
    expect(second!.import_id).toMatch(/:1$/);
  });

  it("does not let a different payee shift another row's counter", () => {
    const a = bankTransaction({ payee: "Cafe", amount: -4.5 });
    const b = bankTransaction({ payee: "Bakery", amount: -4.5 });
    const aAgain = bankTransaction({ payee: "Cafe", amount: -4.5 });

    const mapped = mapTransactions([a, b, aAgain], ACCOUNT);

    expect(mapped[0]!.import_id).toMatch(/:0$/);
    expect(mapped[2]!.import_id).toMatch(/:1$/);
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
