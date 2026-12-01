import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { isCsvFile, listCsvFiles, watchInbox } from "../src/watch.js";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "danske-watch-"));
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting for the watcher");
}

describe("isCsvFile", () => {
  it("accepts .csv in any case", () => {
    expect(isCsvFile("statement.csv")).toBe(true);
    expect(isCsvFile("STATEMENT.CSV")).toBe(true);
  });

  it("rejects anything else, including error sidecars", () => {
    expect(isCsvFile("notes.txt")).toBe(false);
    expect(isCsvFile("statement.csv.error.txt")).toBe(false);
    expect(isCsvFile("statement")).toBe(false);
  });
});

describe("listCsvFiles", () => {
  it("returns only regular CSVs, sorted by name", () => {
    const directory = tempDir();
    writeFileSync(join(directory, "b.csv"), "x");
    writeFileSync(join(directory, "a.csv"), "x");
    writeFileSync(join(directory, "notes.txt"), "x");

    expect(listCsvFiles(directory).map((file) => basename(file))).toEqual([
      "a.csv",
      "b.csv",
    ]);
  });

  it("returns nothing for an empty directory", () => {
    expect(listCsvFiles(tempDir())).toEqual([]);
  });
});

describe("watchInbox", () => {
  it("sweeps files that were already there when it started", async () => {
    const directory = tempDir();
    writeFileSync(join(directory, "old.csv"), "x");
    writeFileSync(join(directory, "ignored.txt"), "x");

    const seen: string[] = [];
    const watcher = watchInbox({
      directory,
      settleMs: 10,
      onFile: (file) => {
        seen.push(basename(file));
      },
    });

    await watcher.ready;
    watcher.close();

    expect(seen).toEqual(["old.csv"]);
  });

  it("creates the directory when it does not exist", async () => {
    const directory = join(tempDir(), "inbox");
    const watcher = watchInbox({ directory, settleMs: 10, onFile: () => {} });

    await watcher.ready;
    watcher.close();

    expect(listCsvFiles(directory)).toEqual([]);
  });

  it("picks up a file dropped while it is running", async () => {
    const directory = tempDir();
    const seen: string[] = [];
    const watcher = watchInbox({
      directory,
      settleMs: 20,
      onFile: (file) => {
        seen.push(basename(file));
      },
    });

    await watcher.ready;
    writeFileSync(join(directory, "new.csv"), "x");
    await waitFor(() => seen.includes("new.csv"));
    watcher.close();

    expect(seen).toEqual(["new.csv"]);
  });

  it("hands over a file once, even when it changes twice in quick succession", async () => {
    const directory = tempDir();
    const seen: string[] = [];
    const watcher = watchInbox({
      directory,
      settleMs: 150,
      onFile: (file) => {
        seen.push(basename(file));
      },
    });

    await watcher.ready;
    writeFileSync(join(directory, "chunked.csv"), "first");
    writeFileSync(join(directory, "chunked.csv"), "first and second");
    await waitFor(() => seen.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    watcher.close();

    expect(seen).toEqual(["chunked.csv"]);
  });

  it("ignores a file that disappears before the settle timer fires", async () => {
    const directory = tempDir();
    const seen: string[] = [];
    const watcher = watchInbox({
      directory,
      settleMs: 100,
      onFile: (file) => {
        seen.push(basename(file));
      },
    });

    await watcher.ready;
    const file = join(directory, "vanished.csv");
    writeFileSync(file, "x");
    // Archiving the file is a rename out of the directory, which fires one more
    // event for a path that is already gone.
    rmSync(file);
    await new Promise((resolve) => setTimeout(resolve, 400));
    watcher.close();

    expect(seen).toEqual([]);
  });

  it("reports a failing handler instead of losing it", async () => {
    const directory = tempDir();
    writeFileSync(join(directory, "bad.csv"), "x");

    const reported: string[] = [];
    const watcher = watchInbox({
      directory,
      settleMs: 10,
      onFile: () => {
        throw new Error("parser exploded");
      },
      onError: (_file, error) => {
        reported.push(error instanceof Error ? error.message : String(error));
      },
    });

    await watcher.ready;
    watcher.close();

    expect(reported).toEqual(["parser exploded"]);
  });

  it("keeps sweeping after one file fails", async () => {
    const directory = tempDir();
    writeFileSync(join(directory, "a.csv"), "x");
    writeFileSync(join(directory, "b.csv"), "x");

    const handled: string[] = [];
    const watcher = watchInbox({
      directory,
      settleMs: 10,
      onFile: (file) => {
        if (basename(file) === "a.csv") {
          throw new Error("boom");
        }
        handled.push(basename(file));
      },
      onError: () => {},
    });

    await watcher.ready;
    watcher.close();

    expect(handled).toEqual(["b.csv"]);
  });
});
