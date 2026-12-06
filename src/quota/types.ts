/** One quota window as shown in the panel; `kind` also selects the row label (5h / 7d / 30d). */
export type WindowKind = "5h" | "weekly" | "monthly";

export interface QuotaWindow {
  kind: WindowKind;
  /** Share of the window already used (0–100); null when the API gave nothing usable. */
  usedPercent: number | null;
  remainingPercent: number | null;
  used: number | null;
  limit: number | null;
  remaining: number | null;
  /** ISO timestamp of the window reset; null when unknown or out of range. */
  resetAt: string | null;
}

export interface Balance {
  total: number;
  /** ISO 4217 code, e.g. CNY / USD. */
  currency: string;
}

/** Everything one adapter could read from one credential; null/empty always means "the API has no such data". */
export interface AdapterResult {
  plan: string | null;
  windows: QuotaWindow[];
  balance: Balance | null;
}

/** One panel row: a connected provider (or several sharing a credential) with its latest fetch outcome. */
export interface ProviderQuota {
  /** Stable row id: the adapter id. */
  id: string;
  /** Display name, taken from opencode's provider catalog. */
  label: string;
  /** opencode provider ids this row speaks for — used to spot the provider of the current model. */
  providerIDs: string[];
  plan: string | null;
  windows: QuotaWindow[];
  balance: Balance | null;
  /** Friendly Chinese message of the latest failure; null when the latest fetch succeeded. */
  error: string | null;
  /** True while windows/balance are kept from an earlier success because the latest fetch failed. */
  stale: boolean;
}
