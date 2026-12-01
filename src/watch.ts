/// Watches `inbox/` for new CSV files.
///
/// Two independent sources of work on purpose: a startup sweep of whatever is
/// already sitting there (a file dropped while the tool was off must not be
/// lost) and the live watch (a file dropped while it runs is picked up at once).
///
/// Uses Node's built-in `fs.watch`. No dependency: Linux inotify watches a
/// directory, and `inbox/` is flat, which is the easy case.

import { existsSync, mkdirSync, readdirSync, statSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { join } from "node:path";

export const INBOX_DIRECTORY = "inbox";

/// A file is only handed over once it has stopped changing for this long. A copy
/// that is still in progress would otherwise be parsed half-written.
const DEFAULT_SETTLE_MS = 500;

export interface WatchInboxOptions {
  directory?: string;
  settleMs?: number;
  /// Called once per file. May be async; files are handled one at a time.
  onFile: (file: string) => Promise<void> | void;
  /// Called when `onFile` throws or the watch itself fails. Never swallowed.
  onError?: (file: string, error: unknown) => void;
}

export interface InboxWatcher {
  /// Resolves when the startup sweep has finished.
  ready: Promise<void>;
  close: () => void;
}

export function isCsvFile(file: string): boolean {
  return file.toLowerCase().endsWith(".csv");
}

/// The CSVs currently in the directory, sorted by name so runs are repeatable.
export function listCsvFiles(directory: string): string[] {
  return readdirSync(directory)
    .filter(isCsvFile)
    .map((name) => join(directory, name))
    .filter((file) => statSync(file).isFile())
    .sort();
}

export function watchInbox(options: WatchInboxOptions): InboxWatcher {
  const directory = options.directory ?? INBOX_DIRECTORY;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  const onError = options.onError ?? reportToStderr;

  mkdirSync(directory, { recursive: true });

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inFlight = new Set<string>();
  let closed = false;

  const handle = async (file: string): Promise<void> => {
    if (closed || inFlight.has(file)) {
      return;
    }

    inFlight.add(file);
    try {
      await options.onFile(file);
    } catch (error) {
      onError(file, error);
    } finally {
      inFlight.delete(file);
    }
  };

  /// Restarts the settle timer, so a file written in several chunks is handled
  /// once, after the last chunk.
  const schedule = (file: string): void => {
    const existing = timers.get(file);
    if (existing) {
      clearTimeout(existing);
    }

    timers.set(
      file,
      setTimeout(() => {
        timers.delete(file);
        // The file can be gone by now: moving an imported statement out of
        // inbox/ is itself a filesystem event, so one more pass is scheduled
        // for a path that no longer exists.
        if (existsSync(file)) {
          void handle(file);
        }
      }, settleMs),
    );
  };

  const watcher: FSWatcher = watch(directory, (_event, filename) => {
    if (filename === null) {
      return;
    }

    const file = join(directory, filename.toString());
    if (isCsvFile(file)) {
      schedule(file);
    }
  });
  watcher.on("error", (error) => onError(directory, error));

  const ready = (async () => {
    for (const file of listCsvFiles(directory)) {
      await handle(file);
    }
  })();

  const close = (): void => {
    closed = true;
    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
    watcher.close();
  };

  return { ready, close };
}

function reportToStderr(file: string, error: unknown): void {
  console.error(
    `${file}: ${error instanceof Error ? error.message : String(error)}`,
  );
}
