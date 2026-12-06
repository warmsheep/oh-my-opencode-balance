/**
 * Fetches every resolved source in parallel and shapes the outcome into panel rows.
 * A failing source never affects the others: it becomes an error on its own row, and — for a
 * limited time — keeps showing its last successful numbers so one dropped request does not
 * blank the panel (the stale-while-error behaviour of oh-my-dashboard's quotaService).
 */
import { hasDisplayData, orderWindows } from "./derive";
import { friendlyRequestError, type Fetch, type Net } from "./net";
import type { Source } from "./resolve";
import type { ProviderQuota } from "./types";

const DEFAULT_TIMEOUT_MS = 10_000;

/** How long a failed row keeps showing its last successful numbers (marked stale). */
export const STALE_MAX_AGE_MS = 30 * 60_000;

export interface FetchOptions {
  /** Injection point for tests; defaults to the global fetch. */
  fetchFn?: Fetch;
  timeoutMs?: number;
  now?: () => Date;
}

/**
 * Identity of a row in the stale cache. The adapter id alone is not unique: two providers
 * (e.g. `opencode` and `opencode-go` holding different keys) can share an adapter, and a
 * failure on one must never resurrect the other's numbers.
 */
const cacheKey = (source: Source): string => JSON.stringify([source.id, source.secret]);

/** Last successful result of one row, with the time it was fetched. */
export interface LastGood {
  quota: ProviderQuota;
  fetchedAtMs: number;
}

export interface FetchResult {
  rows: ProviderQuota[];
  /** `previous` updated with this round's successes; feed it back into the next call. */
  lastGood: Map<string, LastGood>;
}

export async function fetchQuota(
  sources: readonly Source[],
  previous: ReadonlyMap<string, LastGood>,
  options: FetchOptions = {},
): Promise<FetchResult> {
  const net: Net = { fetch: options.fetchFn ?? fetch, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS };
  const nowMs = (options.now ?? (() => new Date()))().getTime();
  // All sources in flight at once, on purpose. oh-my-dashboard caps itself at two concurrent
  // requests because it shares the VS Code extension host's libuv threadpool; this plugin
  // runs in the TUI's own process, and every request is bounded by its own timeout.
  const settled = await Promise.allSettled(sources.map(async (source) => source.fetch(net, source.secret)));
  const lastGood = new Map(previous);
  const rows = settled.map((outcome, index): ProviderQuota => {
    const source = sources[index];
    if (outcome.status === "fulfilled") {
      const quota: ProviderQuota = {
        id: source.id,
        label: source.label,
        providerIDs: [...source.providerIDs],
        plan: outcome.value.plan,
        windows: orderWindows(outcome.value.windows),
        balance: outcome.value.balance,
        error: null,
        stale: false,
      };
      lastGood.set(cacheKey(source), { quota, fetchedAtMs: nowMs });
      return quota;
    }
    const error = friendlyRequestError(outcome.reason);
    const cached = previous.get(cacheKey(source));
    // Stale-while-error: keep the last successful numbers for a while, failure shown beside them.
    if (cached !== undefined && nowMs - cached.fetchedAtMs <= STALE_MAX_AGE_MS && hasDisplayData(cached.quota)) {
      return { ...cached.quota, error, stale: true };
    }
    return {
      id: source.id,
      label: source.label,
      providerIDs: [...source.providerIDs],
      plan: null,
      windows: [],
      balance: null,
      error,
      stale: false,
    };
  });
  return { rows, lastGood };
}
