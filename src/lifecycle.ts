/// What happens to a statement after the importer has seen it.
///
/// Success: `inbox/foo.csv` -> `processed/YYYY-MM/foo.csv`.
/// Failure: `inbox/foo.csv` -> `failed/foo.csv` plus `failed/foo.csv.error.txt`.
///
/// Input is never deleted, only moved, and never overwritten: a second file with
/// the same name gets a counter. Losing a statement you cannot re-download is
/// the one kind of damage this tool must not do.

import {
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { redactAccountNumbers } from "./redact.js";

export const PROCESSED_DIRECTORY = "processed";
export const FAILED_DIRECTORY = "failed";

export interface LifecycleOptions {
  processedDirectory?: string;
  failedDirectory?: string;
}

/// Moves an imported file into `processed/YYYY-MM/` and returns its new path.
///
/// The month comes from the file's modification time, which for a downloaded
/// statement is roughly when it was exported - more meaningful than "the month
/// the watcher happened to run".
export function archiveFile(
  file: string,
  options: LifecycleOptions = {},
): string {
  const root = options.processedDirectory ?? PROCESSED_DIRECTORY;
  const month = monthOf(statSync(file).mtime);
  const target = freePath(join(root, month, basename(file)));

  mkdirSync(dirname(target), { recursive: true });
  renameSync(file, target);
  return target;
}

/// Moves an unimportable file into `failed/` and writes the reason next to it.
/// Returns the new path.
export function quarantineFile(
  file: string,
  error: unknown,
  options: LifecycleOptions = {},
): string {
  const root = options.failedDirectory ?? FAILED_DIRECTORY;
  const target = freePath(join(root, basename(file)));

  mkdirSync(dirname(target), { recursive: true });
  renameSync(file, target);

  // Written after the move: if this fails, the file is still safe in failed/.
  writeFileSync(
    `${target}.error.txt`,
    sidecar(
      file,
      target,
      error instanceof Error ? error.message : String(error),
    ),
  );
  return target;
}

/// `2026-03-15T10:00:00Z` -> `2026-03`. Local time on purpose: a statement
/// downloaded at 00:30 on the 1st belongs to that month, not the previous one.
export function monthOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}`;
}

/// Returns `path` if it is free, otherwise `stem-2.ext`, `stem-3.ext`, ...
function freePath(path: string): string {
  if (!existsSync(path)) {
    return path;
  }

  const extension = extname(path);
  const stem = path.slice(0, path.length - extension.length);

  for (let counter = 2; counter < 1000; counter++) {
    const candidate = `${stem}-${counter}${extension}`;
    if (!existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Cannot find a free filename near ${path}`);
}

function sidecar(original: string, movedTo: string, reason: string): string {
  return [
    `file: ${redactAccountNumbers(original)}`,
    `moved_to: ${redactAccountNumbers(movedTo)}`,
    `failed_at: ${new Date().toISOString()}`,
    `reason: ${reason}`,
    "",
  ].join("\n");
}
