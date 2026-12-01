import "dotenv/config";

export interface Config {
  token: string;
  budgetId: string;
  accountId: string;
  dryRun: boolean;
}

/// Thrown when .env is missing something. Message is meant for humans.
export class ConfigError extends Error {}

function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/// Only the token is needed for read-only discovery commands (`npm run budgets`).
export function loadToken(): string {
  const token = read("YNAB_TOKEN");
  if (!token) {
    throw new ConfigError(
      "YNAB_TOKEN is missing. Copy .env.example to .env and paste a token from " +
        "YNAB -> Account Settings -> Developer Settings.",
    );
  }
  return token;
}

/// Everything needed to import transactions.
export function loadConfig(): Config {
  const missing = ["YNAB_TOKEN", "YNAB_BUDGET_ID", "YNAB_ACCOUNT_ID"].filter(
    (name) => !read(name),
  );

  if (missing.length > 0) {
    throw new ConfigError(
      `Missing environment variable(s): ${missing.join(", ")}.\n` +
        "Run `npm run budgets` to look up the ids, then copy them into .env.",
    );
  }

  return {
    token: read("YNAB_TOKEN")!,
    budgetId: read("YNAB_BUDGET_ID")!,
    accountId: read("YNAB_ACCOUNT_ID")!,
    dryRun: parseDryRun(read("DRY_RUN")),
  };
}

function parseDryRun(value: string | undefined): boolean {
  if (value === undefined) {
    return true;
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  throw new ConfigError(`DRY_RUN must be "true" or "false", got "${value}".`);
}
