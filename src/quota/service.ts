/**
 * Fetches every resolved source in parallel and shapes the outcome into rows. A failing
 * source never affects the others: it becomes a row that carries the reason in `error` and
 * has no windows and no balance (the sidebar shows such a row as "0%?").
 */
import { orderWindows } from "./derive";
import { friendlyRequestError, type Fetch, type Net } from "./net";
import type { Source } from "./resolve";
import type { ProviderQuota } from "./types";

const DEFAULT_TIMEOUT_MS = 10_000;

export interface FetchOptions {
  /** Injection point for tests; defaults to the global fetch. */
  fetchFn?: Fetch;
  timeoutMs?: number;
}

export async function fetchQuota(sources: readonly Source[], options: FetchOptions = {}): Promise<ProviderQuota[]> {
  const net: Net = { fetch: options.fetchFn ?? fetch, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS };
  // All sources in flight at once, on purpose. oh-my-dashboard caps itself at two concurrent
  // requests because it shares the VS Code extension host's libuv threadpool; this plugin
  // runs in the TUI's own process, and every request is bounded by its own timeout.
  const settled = await Promise.allSettled(sources.map(async (source) => source.fetch(net, source.secret)));
  return settled.map((outcome, index): ProviderQuota => {
    const source = sources[index];
    if (outcome.status === "fulfilled") {
      return {
        id: source.id,
        label: source.label,
        providerIDs: [...source.providerIDs],
        plan: outcome.value.plan,
        windows: orderWindows(outcome.value.windows),
        balance: outcome.value.balance,
        error: null,
      };
    }
    return {
      id: source.id,
      label: source.label,
      providerIDs: [...source.providerIDs],
      plan: null,
      windows: [],
      balance: null,
      error: friendlyRequestError(outcome.reason),
    };
  });
}
