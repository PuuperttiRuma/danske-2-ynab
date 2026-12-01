import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { archiveFile, monthOf, quarantineFile } from "../src/lifecycle.js";

const MARCH = new Date("2026-03-15T10:00:00Z");

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "danske-lifecycle-"));
}

function inboxWith(name: string, contents = "statement"): string {
  const inbox = join(tempDir(), "inbox");
  mkdirSync(inbox, { recursive: true });
  const file = join(inbox, name);
  writeFileSync(file, contents);
  utimesSync(file, MARCH, MARCH);
  return file;
}

describe("monthOf", () => {
  it("formats as YYYY-MM", () => {
    expect(monthOf(new Date(2026, 2, 15))).toBe("2026-03");
    expect(monthOf(new Date(2026, 11, 31))).toBe("2026-12");
  });
});

describe("archiveFile", () => {
  it("moves the file into processed/YYYY-MM", () => {
    const file = inboxWith("statement.csv");
    const root = join(tempDir(), "processed");

    const target = archiveFile(file, { processedDirectory: root });

    expect(target).toBe(join(root, "2026-03", "statement.csv"));
    expect(existsSync(target)).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it("keeps the contents intact", () => {
    const file = inboxWith("statement.csv", "Pvm;Luokka");
    const target = archiveFile(file, {
      processedDirectory: join(tempDir(), "processed"),
    });

    expect(readFileSync(target, "utf8")).toBe("Pvm;Luokka");
  });

  it("creates the month directory", () => {
    const file = inboxWith("statement.csv");
    const root = join(tempDir(), "processed");

    archiveFile(file, { processedDirectory: root });

    expect(existsSync(join(root, "2026-03"))).toBe(true);
  });

  it("never overwrites an existing archive", () => {
    const root = join(tempDir(), "processed");
    const first = archiveFile(inboxWith("statement.csv"), {
      processedDirectory: root,
    });
    const second = archiveFile(inboxWith("statement.csv"), {
      processedDirectory: root,
    });

    expect(first).toBe(join(root, "2026-03", "statement.csv"));
    expect(second).toBe(join(root, "2026-03", "statement-2.csv"));
    expect(existsSync(first)).toBe(true);
    expect(existsSync(second)).toBe(true);
  });
});

describe("quarantineFile", () => {
  it("moves the file into failed/ and returns where it went", () => {
    const file = inboxWith("broken.csv");
    const root = join(tempDir(), "failed");

    const target = quarantineFile(file, new Error("line 3: bad amount"), {
      failedDirectory: root,
    });

    expect(target).toBe(join(root, "broken.csv"));
    expect(existsSync(target)).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it("writes the reason next to it", () => {
    const file = inboxWith("broken.csv");
    const root = join(tempDir(), "failed");

    const target = quarantineFile(file, new Error("line 3: bad amount"), {
      failedDirectory: root,
    });

    const sidecar = readFileSync(`${target}.error.txt`, "utf8");
    expect(sidecar).toContain("line 3: bad amount");
    expect(sidecar).toContain(basename(file));
  });

  it("records the original path, not just the basename", () => {
    const file = inboxWith("broken.csv");
    const root = join(tempDir(), "failed");

    const target = quarantineFile(file, new Error("boom"), {
      failedDirectory: root,
    });

    expect(readFileSync(`${target}.error.txt`, "utf8")).toContain(
      `file: ${file}`,
    );
  });

  it("does not overwrite an earlier failure with the same name", () => {
    const root = join(tempDir(), "failed");
    quarantineFile(inboxWith("broken.csv"), new Error("first"), {
      failedDirectory: root,
    });
    const second = quarantineFile(
      inboxWith("broken.csv"),
      new Error("second"),
      {
        failedDirectory: root,
      },
    );

    expect(second).toBe(join(root, "broken-2.csv"));
    expect(readFileSync(`${second}.error.txt`, "utf8")).toContain("second");
  });
});
