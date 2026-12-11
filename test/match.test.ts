/// The second net: rows whose `import_id` the budget already holds.
///
/// The rule is exact string comparison, so these tests are about what counts as
/// "already there" and what does not - never about payees or dates. No network:
/// a fake client returns whatever transactions a test wants YNAB to have.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  budgetImportIds,
  buildPlan,
  compareWithBudget,
  earliestDate,
  splitByExisting,
} from "../src/import.js";
import type { YnabTransaction } from "../src/types.js";
import type { YnabClient } from "../src/ynab.js";

const ACCOUNT = "account-uuid";
const BUDGET = "budget-uuid";
const HEADER =
  '"Pvm";"Luokka";"Alaluokka";"Saaja/Maksaja";"Määrä";"Saldo";"Tila";"Tarkastus"';

function fixturePath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

function tempFile(rows: string[]): string {
  const file = join(
    mkdtempSync(join(tmpdir(), "danske-match-")),
    "statement.csv",
  );
  writeFileSync(file, [HEADER, ...rows].join("\n"));
  return file;
}

function row(
  date: string,
  payee: string,
  amount: string,
  status = "Toteutunut",
) {
  return `"${date}";"Kahvi";"";"${payee}";"${amount}";"";"${status}";""`;
}

function ynabTransaction(
  overrides: Partial<YnabTransaction> = {},
): YnabTransaction {
  return {
    id: "ynab-id",
    date: "2024-02-16",
    amount: -6000,
    payee_name: "Bar Baari",
    cleared: "cleared",
    approved: false,
    account_id: ACCOUNT,
    transfer_account_id: null,
    import_id: "YNAB:-6000:2024-02-16:1",
    deleted: false,
    ...overrides,
  };
}

interface FakeReader {
  client: YnabClient;
  requests: Array<{ budgetId: string; accountId: string; sinceDate: string }>;
}

function fakeReader(transactions: YnabTransaction[]): FakeReader {
  const requests: FakeReader["requests"] = [];
  const client = {
    getTransactions: async (
      budgetId: string,
      accountId: string,
      sinceDate: string,
    ) => {
      requests.push({ budgetId, accountId, sinceDate });
      return transactions;
    },
  } as unknown as YnabClient;

  return { client, requests };
}

describe("budgetImportIds", () => {
  it("keeps the ids of rows that came in through an importer", () => {
    const ids = budgetImportIds([
      ynabTransaction({ import_id: "YNAB:-6000:2024-02-16:1" }),
      ynabTransaction({ import_id: "YNAB:-6000:2024-02-16:2" }),
    ]);

    expect([...ids]).toEqual([
      "YNAB:-6000:2024-02-16:1",
      "YNAB:-6000:2024-02-16:2",
    ]);
  });

  it("ignores a hand-typed row, which carries no id at all", () => {
    expect([
      ...budgetImportIds([ynabTransaction({ import_id: null })]),
    ]).toEqual([]);
  });

  it("ignores a deleted row, whose id YNAB frees up again", () => {
    expect(
      budgetImportIds([
        ynabTransaction({ import_id: "YNAB:1:2024-02-16:1", deleted: true }),
      ]),
    ).toEqual(new Set());
  });
});

describe("splitByExisting", () => {
  it("takes out the row the budget already has", () => {
    const plan = buildPlan(
      tempFile([row("16.02.2024", "Bar Baari", "-6,00")]),
      ACCOUNT,
    );

    const { toSend, alreadyThere } = splitByExisting(
      plan,
      new Set(["YNAB:-6000:2024-02-16:1"]),
    );

    expect(toSend.send).toHaveLength(0);
    expect(alreadyThere).toHaveLength(1);
    expect(alreadyThere[0]!.source.payee).toBe("Bar Baari");
  });

  it("keeps the row the budget does not have", () => {
    const plan = buildPlan(
      tempFile([row("16.02.2024", "Bar Baari", "-6,00")]),
      ACCOUNT,
    );

    const { toSend, alreadyThere } = splitByExisting(
      plan,
      new Set(["YNAB:-9999:2024-02-16:1"]),
    );

    expect(toSend.send).toHaveLength(1);
    expect(alreadyThere).toHaveLength(0);
  });

  it("counts repeats: two in the budget, three in the file, one is sent", () => {
    const plan = buildPlan(fixturePath("danske-utf8-bom.csv"), ACCOUNT);
    const beers = plan.send.filter(
      ({ source }) => source.payee === "Bar Baari",
    );

    const { toSend, alreadyThere } = splitByExisting(
      plan,
      new Set([
        "YNAB:-6000:2024-02-16:1",
        "YNAB:-6000:2024-02-16:2",
        "YNAB:-100000:2024-01-08:1",
      ]),
    );

    expect(beers).toHaveLength(3);
    expect(alreadyThere).toHaveLength(2);
    expect(toSend.send).toHaveLength(plan.send.length - 2);
    expect(
      toSend.send
        .filter(({ source }) => source.payee === "Bar Baari")
        .map(({ transaction }) => transaction.import_id),
    ).toEqual(["YNAB:-6000:2024-02-16:3"]);
  });
});

describe("earliestDate", () => {
  it("is the first date the plan would send, which bounds the read", () => {
    const plan = buildPlan(
      tempFile([
        row("12.02.2024", "Cafe", "-4,50"),
        row("10.02.2024", "Kioski", "-2,00"),
        row("11.02.2024", "Varaus", "-9,00", "Odottaa"),
      ]),
      ACCOUNT,
    );

    expect(earliestDate(plan)).toBe("2024-02-10");
  });

  it("is undefined when every row is already known", () => {
    const plan = buildPlan(
      tempFile([row("11.02.2024", "Varaus", "-9,00", "Odottaa")]),
      ACCOUNT,
    );

    expect(plan.send).toHaveLength(0);
    expect(earliestDate(plan)).toBeUndefined();
  });
});

describe("compareWithBudget", () => {
  it("reads from the earliest row of the statement", async () => {
    const plan = buildPlan(
      tempFile([
        row("12.02.2024", "Cafe", "-4,50"),
        row("10.02.2024", "Kioski", "-2,00"),
      ]),
      ACCOUNT,
    );
    const { client, requests } = fakeReader([]);

    await compareWithBudget(plan, client, BUDGET, ACCOUNT);

    expect(requests).toEqual([
      { budgetId: BUDGET, accountId: ACCOUNT, sinceDate: "2024-02-10" },
    ]);
  });

  it("makes no request when there is nothing left to send", async () => {
    const plan = buildPlan(
      tempFile([row("11.02.2024", "Varaus", "-9,00", "Odottaa")]),
      ACCOUNT,
    );
    const { client, requests } = fakeReader([]);

    const { toSend, alreadyThere } = await compareWithBudget(
      plan,
      client,
      BUDGET,
      ACCOUNT,
    );

    expect(requests).toHaveLength(0);
    expect(toSend.send).toHaveLength(0);
    expect(alreadyThere).toHaveLength(0);
  });

  it("sends only the third beer when YNAB has the first two", async () => {
    const plan = buildPlan(fixturePath("danske-utf8-bom.csv"), ACCOUNT);
    const { client } = fakeReader([
      ynabTransaction(),
      ynabTransaction({ import_id: "YNAB:-6000:2024-02-16:2" }),
    ]);

    const { toSend, alreadyThere } = await compareWithBudget(
      plan,
      client,
      BUDGET,
      ACCOUNT,
    );

    expect(alreadyThere).toHaveLength(2);
    expect(
      toSend.send
        .filter(({ source }) => source.payee === "Bar Baari")
        .map(({ transaction }) => transaction.import_id),
    ).toEqual(["YNAB:-6000:2024-02-16:3"]);
  });

  it("goes quiet on a second run, when YNAB has every row", async () => {
    const first = buildPlan(fixturePath("danske-utf8-bom.csv"), ACCOUNT);
    const existing = first.send.map(({ transaction }) =>
      ynabTransaction({
        date: transaction.date,
        amount: transaction.amount,
        payee_name: transaction.payee_name ?? null,
        import_id: transaction.import_id!,
      }),
    );
    const { client } = fakeReader(existing);

    const { toSend, alreadyThere } = await compareWithBudget(
      first,
      client,
      BUDGET,
      ACCOUNT,
    );

    expect(first.send).toHaveLength(102);
    expect(toSend.send).toHaveLength(0);
    expect(alreadyThere).toHaveLength(102);
  });
});
