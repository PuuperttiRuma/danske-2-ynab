import axios from "axios";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  Account,
  BudgetSummary,
  NewTransaction,
  YnabTransaction,
} from "./types.js";

const BASE_URL = "https://api.ynab.com/v1";
const TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;

interface Envelope<T> {
  data: T;
}

export class YnabError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "YnabError";
  }
}

/// Thin wrapper over the parts of the YNAB API this project uses.
/// Create-only: there are deliberately no update or delete methods.
export class YnabClient {
  constructor(private readonly token: string) {}

  async getBudgets(): Promise<BudgetSummary[]> {
    const data = await this.request<{ budgets: BudgetSummary[] }>("/budgets");
    return data.budgets;
  }

  async getAccounts(budgetId: string): Promise<Account[]> {
    const data = await this.request<{ accounts: Account[] }>(
      `/budgets/${budgetId}/accounts`,
    );
    return data.accounts;
  }

  async createTransaction(
    budgetId: string,
    transaction: NewTransaction,
  ): Promise<{ id: string; duplicate_import_id?: boolean }> {
    const data = await this.request<{
      transaction: { id: string; duplicate_import_id?: boolean };
    }>(`/budgets/${budgetId}/transactions`, "POST", { transaction });
    return data.transaction;
  }

  /// Existing transactions of one account, from `sinceDate` onwards.
  ///
  /// Read-only, and the only reason this client has a GET for transactions: the
  /// duplicate check needs the `import_id`s already in the budget. The API has
  /// no upper bound, so the caller filters by date if it cares.
  async getTransactions(
    budgetId: string,
    accountId: string,
    sinceDate: string,
  ): Promise<YnabTransaction[]> {
    const data = await this.request<{ transactions: YnabTransaction[] }>(
      `/budgets/${budgetId}/accounts/${accountId}/transactions` +
        `?since_date=${encodeURIComponent(sinceDate)}`,
    );
    return data.transactions;
  }

  private async request<T>(
    path: string,
    method: "GET" | "POST" = "GET",
    body?: unknown,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await axios.request<Envelope<T>>({
          url: `${BASE_URL}${path}`,
          method,
          data: body,
          timeout: TIMEOUT_MS,
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Content-Type": "application/json",
          },
        });
        return response.data.data;
      } catch (error) {
        const status = axios.isAxiosError(error)
          ? error.response?.status
          : undefined;
        const retryable =
          status === 429 || (status !== undefined && status >= 500);

        if (retryable && attempt < MAX_ATTEMPTS) {
          await sleep(attempt * 1_000);
          continue;
        }
        throw new YnabError(describeError(error, path, method), status);
      }
    }
  }
}

/// Never include the request config here: it contains the Authorization header.
function describeError(error: unknown, path: string, method: string): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const detail = (error.response?.data as { error?: { detail?: string } })
      ?.error?.detail;
    const reason =
      detail ??
      (status === 401
        ? "the token was rejected; check YNAB_TOKEN"
        : status === 429
          ? "rate limited by YNAB; try again in an hour"
          : error.code === "ECONNABORTED"
            ? "request timed out"
            : error.message);

    return `YNAB ${method} ${path} failed${status ? ` (HTTP ${status})` : ""}: ${reason}`;
  }
  return `YNAB ${method} ${path} failed: ${String(error)}`;
}
