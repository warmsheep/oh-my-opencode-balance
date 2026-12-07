import { describe, expect, test } from "bun:test";

import type { Source } from "./resolve";
import { fetchQuota } from "./service";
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

const source = (id: string, fetch: Source["fetch"], secret = "s"): Source => ({
  id,
  label: id.toUpperCase(),
  providerIDs: [id],
  fetch,
  secret,
});

const succeed =
  (...windows: QuotaWindow[]) =>
  async () => ({ plan: "pro", windows, balance: null });
const fail = () => async (): Promise<never> => {
  throw new Error("boom");
};

describe("fetchQuota", () => {
  test("orders windows 5h → weekly → monthly and records the plan", async () => {
    const rows = await fetchQuota([source("kimi", succeed(window("monthly", 10), window("5h", 90), window("weekly", 50)))]);
    expect(rows).toEqual([
      {
        id: "kimi",
        label: "KIMI",
        providerIDs: ["kimi"],
        plan: "pro",
        windows: [window("5h", 90), window("weekly", 50), window("monthly", 10)],
        balance: null,
        error: null,
      },
    ]);
  });

  test("one failing source never affects the others; its row carries the reason and no data", async () => {
    const rows = await fetchQuota([source("a", fail()), source("b", succeed(window("5h", 1)))]);
    expect(rows[0]).toEqual({
      id: "a",
      label: "A",
      providerIDs: ["a"],
      plan: null,
      windows: [],
      balance: null,
      error: "boom",
    });
    expect(rows[1]).toMatchObject({ id: "b", error: null, windows: [window("5h", 1)] });
  });

  test("transport failures are recorded with their friendly messages", async () => {
    const timeout = () => async (): Promise<never> => {
      const error = new Error("aborted");
      error.name = "TimeoutError";
      throw error;
    };
    const offline = () => async (): Promise<never> => {
      throw new TypeError("fetch failed");
    };
    const rows = await fetchQuota([source("a", timeout()), source("b", offline())]);
    expect(rows.map((row) => row.error)).toEqual(["网络请求超时，请检查网络连接", "网络不可用，请检查网络连接"]);
  });

  test("reads each source with its own credential and the shared timeout", async () => {
    const seen: Array<[number, string]> = [];
    const record: Source["fetch"] = async (net, secret) => {
      seen.push([net.timeoutMs, secret]);
      return { plan: null, windows: [], balance: null };
    };
    await fetchQuota([source("a", record, "key-a"), source("b", record, "key-b")], { timeoutMs: 2500 });
    expect(seen).toEqual([
      [2500, "key-a"],
      [2500, "key-b"],
    ]);
  });
});
