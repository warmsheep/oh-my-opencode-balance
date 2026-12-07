import { describe, expect, test } from "bun:test";

import { WINDOW_ORDER, orderWindows, remainingPercent } from "./derive";
import type { QuotaWindow } from "./types";

const window = (kind: QuotaWindow["kind"], fields: Partial<QuotaWindow> = {}): QuotaWindow => ({
  kind,
  usedPercent: null,
  remainingPercent: null,
  used: null,
  limit: null,
  remaining: null,
  resetAt: null,
  ...fields,
});

describe("remainingPercent", () => {
  test("prefers the API value, else 100 − usedPercent with one decimal, else null", () => {
    expect(remainingPercent(window("5h", { remainingPercent: 72, usedPercent: 50 }))).toBe(72);
    expect(remainingPercent(window("5h", { usedPercent: 33.33 }))).toBe(66.7);
    expect(remainingPercent(window("5h"))).toBeNull();
  });
});

describe("orderWindows", () => {
  test("sorts into the canonical 5h → weekly → monthly order and keeps duplicates adjacent", () => {
    const ordered = orderWindows([window("monthly"), window("5h"), window("weekly"), window("5h")]);
    expect(ordered.map((entry) => entry.kind)).toEqual(["5h", "5h", "weekly", "monthly"]);
    expect(WINDOW_ORDER).toEqual(["5h", "weekly", "monthly"]);
  });
});
