/// `buildPlan` is the boundary between "the file is wrong" and "the code is
/// wrong". A file the parser cannot read at all must come back as a plan error,
/// never as an exception: the watcher only knows how to quarantine a file whose
/// plan carries errors.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildPlan } from "../src/import.js";

const ACCOUNT = "account-uuid";

function fixturePath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

function tempFile(contents: string): string {
  const file = join(
    mkdtempSync(join(tmpdir(), "danske-plan-")),
    "statement.csv",
  );
  writeFileSync(file, contents);
  return file;
}

describe("buildPlan", () => {
  it("separates what is sent from what is skipped", () => {
    const plan = buildPlan(fixturePath("danske-edge-cases.csv"), ACCOUNT);

    expect(plan.send).toHaveLength(1);
    expect(plan.skipped).toHaveLength(2);
    expect(plan.errors).toHaveLength(0);
  });

  it("reports a wrong header instead of throwing", () => {
    const plan = buildPlan(tempFile("not,a,danske,file\n"), ACCOUNT);

    expect(plan.send).toHaveLength(0);
    expect(plan.skipped).toHaveLength(0);
    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0]!.message).toContain("Unexpected header");
  });

  it("reports an empty file instead of throwing", () => {
    const plan = buildPlan(tempFile("\n\n"), ACCOUNT);

    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0]!.message).toBe("File is empty.");
  });

  it("still reports row-level errors with their line number", () => {
    const plan = buildPlan(
      tempFile(
        [
          '"Pvm";"Luokka";"Alaluokka";"Saaja/Maksaja";"Määrä";"Saldo";"Tila";"Tarkastus"',
          '"01.02.2024";"Kahvi";"";"Cafe";"-4,50";"";"Toteutunut";""',
          '"32.02.2024";"Kahvi";"";"Cafe";"-4,50";"";"Toteutunut";""',
        ].join("\n"),
      ),
      ACCOUNT,
    );

    expect(plan.send).toHaveLength(1);
    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0]!.line).toBe(3);
  });
});
