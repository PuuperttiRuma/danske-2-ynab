/// Proves the double dedupe: the local ledger and YNAB's `import_id`.
///
/// No test here touches the network. `fakeClient` stands in for `YnabClient` and
/// records what would have been sent, so "the second run sends nothing" is
/// checked by counting calls, not by trusting a counter.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildPlan, sendPlan, splitByLedger } from "../src/import.js";
import { Ledger } from "../src/ledger.js";
import type { NewTransaction } from "../src/types.js";
import { YnabError } from "../src/ynab.js";
import type { YnabClient } from "../src/ynab.js";

const ACCOUNT = "account-uuid";
const BUDGET = "budget-uuid";

function fixturePath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "danske-idempotency-"));
}

function tempLedger(directory = tempDir()): Ledger {
  return new Ledger(join(directory, "logs", "imported.jsonl"));
}

function ledgerLines(directory: string): Array<Record<string, unknown>> {
  const path = join(directory, "logs", "imported.jsonl");
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

interface FakeClient {
  client: YnabClient;
  calls: NewTransaction[];
}

/// `respond` can throw to simulate an API failure.
function fakeClient(
  respond?: (transaction: NewTransaction) => void,
): FakeClient {
  const calls: NewTransaction[] = [];
  const client = {
    createTransaction: async (
      _budgetId: string,
      transaction: NewTransaction,
    ) => {
      calls.push(transaction);
      respond?.(transaction);
      return { id: `ynab-${calls.length}` };
    },
  } as unknown as YnabClient;

  return { client, calls };
}

/// One whole run: plan, hold back what the ledger knows, send the rest.
async function importOnce(file: string, ledger: Ledger, client: YnabClient) {
  const plan = buildPlan(file, ACCOUNT);
  const { toSend, alreadyImported } = splitByLedger(plan, ledger);
  const report = await sendPlan(client, BUDGET, toSend, ledger);
  return { plan, report, alreadyImported };
}

describe("importing the same file twice", () => {
  it("sends the transactions the first time", async () => {
    const { client, calls } = fakeClient();
    const first = await importOnce(
      fixturePath("danske-edge-cases.csv"),
      tempLedger(),
      client,
    );

    expect(first.report.created).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("sends nothing the second time, and does not call the API at all", async () => {
    const ledger = tempLedger();
    const { client, calls } = fakeClient();
    const file = fixturePath("danske-edge-cases.csv");

    await importOnce(file, ledger, client);
    const second = await importOnce(file, ledger, client);

    expect(second.report.created).toBe(0);
    expect(second.report.duplicates).toBe(0);
    expect(second.alreadyImported).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  it("holds for a full statement: 102 out the first time, 0 the second", async () => {
    const ledger = tempLedger();
    const { client, calls } = fakeClient();
    const file = fixturePath("danske-latin1.csv");

    const first = await importOnce(file, ledger, client);
    expect(first.report.created).toBe(102);

    const second = await importOnce(file, ledger, client);
    expect(second.report.created).toBe(0);
    expect(second.alreadyImported).toHaveLength(102);
    expect(calls).toHaveLength(102);
  });

  it("keeps two genuinely identical rows distinct", async () => {
    const directory = tempDir();
    const file = join(directory, "twins.csv");
    writeFileSync(
      file,
      [
        '"Pvm";"Luokka";"Alaluokka";"Saaja/Maksaja";"Määrä";"Saldo";"Tila";"Tarkastus"',
        '"01.02.2024";"Kahvi";"";"Cafe";"-4,50";"";"Toteutunut";""',
        '"01.02.2024";"Kahvi";"";"Cafe";"-4,50";"";"Toteutunut";""',
      ].join("\n"),
    );

    const ledger = tempLedger(directory);
    const { client, calls } = fakeClient();

    const first = await importOnce(file, ledger, client);
    expect(first.report.created).toBe(2);

    const second = await importOnce(file, ledger, client);
    expect(second.report.created).toBe(0);
    expect(calls).toHaveLength(2);
  });
});

describe("the ledger as the second net", () => {
  it("remembers the YNAB id of what it sent", async () => {
    const directory = tempDir();
    const { client } = fakeClient();

    await importOnce(
      fixturePath("danske-edge-cases.csv"),
      tempLedger(directory),
      client,
    );

    const entries = ledgerLines(directory);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.ynab_id).toBe("ynab-1");
    expect(entries[0]!.import_id).toMatch(/^YNAB:/);
  });

  it("stops asking after a 409, because YNAB already has it", async () => {
    const ledger = tempLedger();
    const file = fixturePath("danske-edge-cases.csv");
    const conflicting = fakeClient(() => {
      throw new YnabError("duplicate import_id", 409);
    });

    const first = await importOnce(file, ledger, conflicting.client);
    expect(first.report.created).toBe(0);
    expect(first.report.duplicates).toBe(1);

    const quiet = fakeClient();
    const second = await importOnce(file, ledger, quiet.client);
    expect(second.alreadyImported).toHaveLength(1);
    expect(quiet.calls).toHaveLength(0);
  });

  it("does not record a failed row, so the next run retries it", async () => {
    const ledger = tempLedger();
    const file = fixturePath("danske-edge-cases.csv");
    const broken = fakeClient(() => {
      throw new YnabError("server exploded", 500);
    });

    const first = await importOnce(file, ledger, broken.client);
    expect(first.report.failed).toHaveLength(1);

    const healthy = fakeClient();
    const second = await importOnce(file, ledger, healthy.client);
    expect(second.report.created).toBe(1);
    expect(healthy.calls).toHaveLength(1);
  });
});
