import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BankTransaction } from "../src/danske.js";
import { splitByLedger } from "../src/import.js";
import type { ImportPlan } from "../src/import.js";
import { Ledger, LedgerError } from "../src/ledger.js";
import { mapTransaction } from "../src/map.js";

const ACCOUNT = "account-uuid";

/// A path whose `logs/` parent does not exist yet.
function tempLedgerPath(): string {
  return join(
    mkdtempSync(join(tmpdir(), "danske-ledger-")),
    "logs",
    "imported.jsonl",
  );
}

function entry(importId: string) {
  return {
    import_id: importId,
    ynab_id: "ynab-transaction-uuid",
    date: "2024-02-21",
    amount: -12340,
    payee: "K-Citymarket",
    budget_id: "budget-uuid",
    account_id: ACCOUNT,
    imported_at: "2026-12-01T12:00:00.000Z",
  };
}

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

function planWith(transactions: BankTransaction[]): ImportPlan {
  return {
    send: transactions.map((source) => ({
      source,
      transaction: mapTransaction(source, ACCOUNT),
    })),
    skipped: [],
    errors: [],
  };
}

describe("Ledger", () => {
  it("starts empty when the file does not exist yet", () => {
    const ledger = new Ledger(tempLedgerPath());
    expect(ledger.size).toBe(0);
    expect(ledger.has("anything")).toBe(false);
  });

  it("remembers what it recorded", () => {
    const ledger = new Ledger(tempLedgerPath());
    ledger.record(entry("dnk:1"));

    expect(ledger.has("dnk:1")).toBe(true);
    expect(ledger.size).toBe(1);
  });

  it("persists across instances, so a new run sees the old ids", () => {
    const path = tempLedgerPath();
    new Ledger(path).record(entry("dnk:1"));

    expect(new Ledger(path).has("dnk:1")).toBe(true);
  });

  it("appends one JSON line per transaction", () => {
    const path = tempLedgerPath();
    const ledger = new Ledger(path);
    ledger.record(entry("dnk:1"));
    ledger.record(entry("dnk:2"));

    const lines = readFileSync(path, "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[1]!).import_id).toBe("dnk:2");
  });

  it("creates the logs directory on first write", () => {
    const path = tempLedgerPath();
    new Ledger(path).record(entry("dnk:1"));

    expect(new Ledger(path).size).toBe(1);
  });

  it("ignores blank lines", () => {
    const path = tempLedgerPath();
    new Ledger(path).record(entry("dnk:1"));
    appendFileSync(path, "\n\n");

    expect(new Ledger(path).size).toBe(1);
  });

  it("throws on a corrupt line instead of silently forgetting it", () => {
    const path = tempLedgerPath();
    new Ledger(path).record(entry("dnk:1"));
    appendFileSync(path, "{ not json\n");

    expect(() => new Ledger(path)).toThrow(LedgerError);
    expect(() => new Ledger(path)).toThrow(/line 2/);
  });
});

describe("splitByLedger", () => {
  it("sends everything when the ledger is empty", () => {
    const plan = planWith([
      bankTransaction(),
      bankTransaction({ payee: "Prisma", amount: -20 }),
    ]);

    const { toSend, alreadyImported } = splitByLedger(
      plan,
      new Ledger(tempLedgerPath()),
    );

    expect(toSend.send).toHaveLength(2);
    expect(alreadyImported).toHaveLength(0);
  });

  it("holds back transactions the ledger already knows", () => {
    const plan = planWith([
      bankTransaction(),
      bankTransaction({ payee: "Prisma", amount: -20 }),
    ]);
    const ledger = new Ledger(tempLedgerPath());
    ledger.record(entry(plan.send[0]!.transaction.import_id!));

    const { toSend, alreadyImported } = splitByLedger(plan, ledger);

    expect(toSend.send).toHaveLength(1);
    expect(toSend.send[0]!.transaction.payee_name).toBe("Prisma");
    expect(alreadyImported).toHaveLength(1);
    expect(alreadyImported[0]!.transaction.payee_name).toBe("K-Citymarket");
  });

  it("keeps skipped rows and parser errors on the plan it returns", () => {
    const plan = planWith([bankTransaction()]);
    const withNoise: ImportPlan = {
      ...plan,
      skipped: [{ source: bankTransaction({ line: 9 }), reason: "pending" }],
      errors: [{ line: 10, message: "boom", raw: "" }],
    };

    const { toSend } = splitByLedger(withNoise, new Ledger(tempLedgerPath()));

    expect(toSend.skipped).toHaveLength(1);
    expect(toSend.errors).toHaveLength(1);
  });
});
