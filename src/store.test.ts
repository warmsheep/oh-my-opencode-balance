import { describe, expect, test } from "bun:test";

import type { ResolveInput, Source } from "./quota/resolve";
import { fetchQuota, type LastGood } from "./quota/service";
import type { ProviderQuota } from "./quota/types";
import { createBalanceStore } from "./store";

const NOW = 1_700_000_000_000;

const nothing = async (): Promise<ResolveInput> => ({ providers: [], integrations: [], credentials: [], mimoCookie: null });

const deepseek: ResolveInput = {
  providers: [{ id: "deepseek", name: "DeepSeek", activation: "auto", integrationID: "deepseek" }],
  integrations: [{ id: "deepseek", connections: [{ type: "credential", id: "c1", label: "API key", method: "key" }] }],
  credentials: [{ id: "c1", integrationID: "deepseek", label: "API key", active: true, value: { type: "key", key: "sk-test" } }],
  mimoCookie: null,
};

/** A fetch that succeeds with an empty result for every source. */
const echo =
  () =>
  async (sources: readonly Source[]): Promise<{ rows: ProviderQuota[]; lastGood: Map<string, LastGood> }> => ({
    rows: sources.map((source) => ({
      id: source.id,
      label: source.label,
      providerIDs: [...source.providerIDs],
      plan: null,
      windows: [],
      balance: null,
      error: null,
      stale: false,
    })),
    lastGood: new Map(),
  });

describe("createBalanceStore", () => {
  test("starts empty; a round publishes rows, unsupported providers and the time", async () => {
    let reads = 0;
    const store = createBalanceStore({
      read: async () => {
        reads += 1;
        return { ...deepseek, providers: [...deepseek.providers, { id: "strata", name: "Strata", activation: "enabled" }] };
      },
      fetchQuota: echo(),
      now: () => NOW,
    });
    expect(store.rows()).toEqual([]);
    expect(store.updatedAt()).toBeNull();
    expect(store.loading()).toBe(false);
    expect(store.readError()).toBeNull();

    await store.refresh();
    expect(reads).toBe(1);
    expect(store.rows().map((row) => row.id)).toEqual(["deepseek"]);
    expect(store.unsupported()).toEqual(["Strata"]);
    expect(store.updatedAt()).toBe(NOW);
    expect(store.loading()).toBe(false);
  });

  test("refresh calls made during a round join that round", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let rounds = 0;
    const store = createBalanceStore({
      read: nothing,
      fetchQuota: async (sources) => {
        rounds += 1;
        await gate;
        return echo()(sources);
      },
    });
    const first = store.refresh();
    const second = store.refresh();
    expect(second).toBe(first);
    expect(store.loading()).toBe(true);
    expect(store.updatedAt()).toBeNull();
    release();
    await first;
    expect(rounds).toBe(1);
    expect(store.loading()).toBe(false);
    expect(store.updatedAt()).not.toBeNull();
  });

  test("a remount inside the min age does not re-read; the refresh button and an older round do", async () => {
    let now = 0;
    let reads = 0;
    let failing = false;
    const store = createBalanceStore({
      read: async () => {
        reads += 1;
        if (failing) {
          throw new Error("offline");
        }
        return nothing();
      },
      fetchQuota: echo(),
      now: () => now,
    });
    await store.refresh(10_000);
    expect(reads).toBe(1);

    now = 5_000;
    await store.refresh(10_000);
    expect(reads).toBe(1);

    await store.refresh();
    expect(reads).toBe(2);

    now = 14_000;
    await store.refresh(10_000);
    expect(reads).toBe(2);

    now = 16_000;
    await store.refresh(10_000);
    expect(reads).toBe(3);
  });

  test("a failed read is never fresh enough to skip", async () => {
    let now = 0;
    let reads = 0;
    let failing = true;
    const store = createBalanceStore({
      read: async () => {
        reads += 1;
        if (failing) {
          throw new Error("offline");
        }
        return nothing();
      },
      fetchQuota: echo(),
      now: () => now,
    });
    await store.refresh(10_000);
    expect(store.readError()).toBe("offline");
    failing = false;
    now = 1_000;
    await store.refresh(10_000);
    expect(reads).toBe(2);
    expect(store.readError()).toBeNull();
  });

  test("a failing read keeps the previous rows on screen, says why, and recovers", async () => {
    let fail = false;
    const store = createBalanceStore({
      read: async () => {
        if (fail) {
          throw new Error("server disconnected");
        }
        return deepseek;
      },
      fetchQuota: echo(),
      now: () => NOW,
    });
    await store.refresh();
    expect(store.rows()).toHaveLength(1);

    fail = true;
    await store.refresh();
    expect(store.rows()).toHaveLength(1);
    expect(store.readError()).toBe("server disconnected");

    fail = false;
    await store.refresh();
    expect(store.readError()).toBeNull();
  });

  test("a provider that starts failing keeps its last successful numbers, marked stale", async () => {
    let offline = false;
    const store = createBalanceStore({
      read: async () => deepseek,
      now: () => NOW,
      // The real fetchQuota, with only the network replaced.
      fetchQuota: (sources, previous, options) =>
        fetchQuota(sources, previous, {
          ...options,
          fetchFn: async () => {
            if (offline) {
              throw new TypeError("fetch failed");
            }
            return new Response(JSON.stringify({ balance_infos: [{ currency: "CNY", total_balance: "5" }] }), { status: 200 });
          },
        }),
    });
    await store.refresh();
    expect(store.rows()[0]).toMatchObject({ id: "deepseek", balance: { total: 5, currency: "CNY" }, error: null, stale: false });

    offline = true;
    await store.refresh();
    expect(store.rows()[0]).toMatchObject({
      balance: { total: 5, currency: "CNY" },
      error: "网络不可用，请检查网络连接",
      stale: true,
    });
    expect(store.readError()).toBeNull();
  });
});
