import { describe, expect, test } from "bun:test";

import type { Source } from "./resolve";
import { STALE_MAX_AGE_MS, fetchQuota } from "./service";
import type { QuotaWindow } from "./types";

const window = (kind: QuotaWindow["kind"], remainingPercent: number): QuotaWindow => ({
  kind,
  usedPercent: 100 - remainingPercent,
  remainingPercent,
  used: null,
  limit: null,
  remaining: null,
  resetAt: null,
});

const source = (id: string, fetch: Source["fetch"]): Source => ({
  id,
  label: id.toUpperCase(),
  providerIDs: [id],
  fetch,
  secret: "s",
});

const succeed =
  (...windows: QuotaWindow[]) =>
  async () => ({ plan: "pro", windows, balance: null });

const fail = () => async (): Promise<never> => {
  throw new Error("boom");
};

describe("fetchQuota", () => {
  test("orders windows 5h → weekly → monthly and records the success", async () => {
    const result = await fetchQuota(
      [source("kimi", succeed(window("monthly", 10), window("5h", 90), window("weekly", 50)))],
      new Map(),
    );
    expect(result.rows).toEqual([
      {
        id: "kimi",
        label: "KIMI",
        providerIDs: ["kimi"],
        plan: "pro",
        windows: [window("5h", 90), window("weekly", 50), window("monthly", 10)],
        balance: null,
        error: null,
        stale: false,
      },
    ]);
    // The cache is keyed by adapter id + credential, not by the id alone.
    expect(result.lastGood.get(JSON.stringify(["kimi", "s"]))?.quota).toEqual(result.rows[0]);
  });

  test("one failing source never affects the others", async () => {
    const result = await fetchQuota([source("a", fail()), source("b", succeed(window("5h", 1)))], new Map());
    expect(result.rows[0]).toMatchObject({ id: "a", error: "boom", windows: [], stale: false });
    expect(result.rows[1]).toMatchObject({ id: "b", error: null });
  });

  test("a failure keeps the last successful numbers (marked stale) within the age limit", async () => {
    let now = 0;
    const options = () => ({ now: () => new Date(now) });
    const first = await fetchQuota([source("a", succeed(window("5h", 42)))], new Map(), options());
    now = STALE_MAX_AGE_MS - 1;
    const stale = await fetchQuota([source("a", fail())], first.lastGood, options());
    expect(stale.rows[0]).toMatchObject({ windows: [window("5h", 42)], error: "boom", stale: true });
    now = STALE_MAX_AGE_MS + 1;
    const expired = await fetchQuota([source("a", fail())], first.lastGood, options());
    expect(expired.rows[0]).toMatchObject({ windows: [], error: "boom", stale: false });
  });

  test("a success without display data is not worth keeping as stale", async () => {
    const first = await fetchQuota([source("a", succeed())], new Map());
    const second = await fetchQuota([source("a", fail())], first.lastGood);
    expect(second.rows[0]).toMatchObject({ windows: [], balance: null, error: "boom", stale: false });
  });

  test("rows sharing an adapter id keep separate stale caches", async () => {
    let firstIsDown = false;
    const keyA = {
      ...source("opencode-go", async () => {
        if (firstIsDown) {
          throw new Error("a down");
        }
        return { plan: "A", windows: [window("5h", 11)], balance: null };
      }),
      secret: "key-a",
    };
    const keyB = {
      ...source("opencode-go", async () => ({ plan: "B", windows: [window("5h", 22)], balance: null })),
      secret: "key-b",
    };
    const first = await fetchQuota([keyA, keyB], new Map());
    expect(first.rows.map((row) => row.plan)).toEqual(["A", "B"]);

    // Before the fix the cache held only B (same id), so A's failure resurrected B's numbers.
    firstIsDown = true;
    const second = await fetchQuota([keyA, keyB], first.lastGood);
    expect(second.rows[0]).toMatchObject({ plan: "A", error: "a down", stale: true, windows: [window("5h", 11)] });
    expect(second.rows[1]).toMatchObject({ plan: "B", error: null, stale: false });
  });

  test("transport failures become friendly messages", async () => {
    const timeout = () => async (): Promise<never> => {
      const error = new Error("aborted");
      error.name = "TimeoutError";
      throw error;
    };
    const offline = () => async (): Promise<never> => {
      throw new TypeError("fetch failed");
    };
    const result = await fetchQuota([source("a", timeout()), source("b", offline())], new Map());
    expect(result.rows.map((row) => row.error)).toEqual(["网络请求超时，请检查网络连接", "网络不可用，请检查网络连接"]);
  });
});
