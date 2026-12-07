/** One quota window as shown in the sidebar; `kind` also selects the row label (5h / 7d / 30d). */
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

/** One sidebar block: a connected provider with the outcome of its latest quota fetch. */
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
  /**
   * Why the latest fetch failed; null when it succeeded. The sidebar never shows this text:
   * a failed row reads "0%?".
   */
  error: string | null;
}
