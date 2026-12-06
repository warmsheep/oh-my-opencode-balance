/**
 * Panel state: one refresh round = re-read the connected providers, resolve them to quota
 * sources, fetch every source, publish the rows. Plain Solid signals with no renderer
 * dependency, so it is tested without a terminal.
 */
import { createSignal, type Accessor } from "solid-js";

import { friendlyRequestError } from "./quota/net";
import { resolveSources, type ResolveInput } from "./quota/resolve";
import { fetchQuota, type LastGood } from "./quota/service";
import type { ProviderQuota } from "./quota/types";

export interface StoreDependencies {
  /** Gathers the connected-provider state (providers, integrations, credentials) from the host. */
  read: () => Promise<ResolveInput>;
  /** Injection point for tests; defaults to the real fetch. */
  fetchQuota?: typeof fetchQuota;
  now?: () => number;
}

export interface BalanceStore {
  rows: Accessor<ProviderQuota[]>;
  /** Connected providers no adapter can query. */
  unsupported: Accessor<string[]>;
  /** Time of the last completed round; null before the first one. */
  updatedAt: Accessor<number | null>;
  loading: Accessor<boolean>;
  /** Why the last round could not even read the connected providers; null when it could. */
  readError: Accessor<string | null>;
  /**
   * Runs one round. Calls made while a round is in flight join that round. With `minAgeMs`
   * (> 0) a last successful round younger than that is fresh enough and nothing is requested.
   */
  refresh: (minAgeMs?: number) => Promise<void>;
}

export function createBalanceStore(deps: StoreDependencies): BalanceStore {
  const fetcher = deps.fetchQuota ?? fetchQuota;
  const now = deps.now ?? (() => Date.now());
  const [rows, setRows] = createSignal<ProviderQuota[]>([]);
  const [unsupported, setUnsupported] = createSignal<string[]>([]);
  const [updatedAt, setUpdatedAt] = createSignal<number | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [readError, setReadError] = createSignal<string | null>(null);
  // Last successful result per row, for stale-while-error display across rounds.
  let lastGood: ReadonlyMap<string, LastGood> = new Map();
  let inFlight: Promise<void> | null = null;

  const refresh = (minAgeMs = 0): Promise<void> => {
    if (inFlight) {
      return inFlight;
    }
    const lastRoundAt = updatedAt();
    if (minAgeMs > 0 && readError() === null && lastRoundAt !== null && now() - lastRoundAt < minAgeMs) {
      return Promise.resolve();
    }
    inFlight = (async () => {
      setLoading(true);
      try {
        const resolved = resolveSources(await deps.read());
        const result = await fetcher(resolved.sources, lastGood, { now: () => new Date(now()) });
        lastGood = result.lastGood;
        setRows(result.rows);
        setUnsupported(resolved.unsupported);
        setUpdatedAt(now());
        setReadError(null);
      } catch (error) {
        // The host could not list the connected providers: keep the previous rows on screen.
        setReadError(friendlyRequestError(error));
      } finally {
        setLoading(false);
        inFlight = null;
      }
    })();
    return inFlight;
  };

  return { rows, unsupported, updatedAt, loading, readError, refresh };
}
