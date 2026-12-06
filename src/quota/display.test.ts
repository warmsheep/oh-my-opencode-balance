import { describe, expect, test } from "bun:test";

import {
  BALANCE_LABEL,
  WINDOW_LABELS,
  balanceLevel,
  barCells,
  displayWidth,
  formatClock,
  formatMoney,
  formatPercent,
  formatReset,
  orderRows,
  remainingLevel,
} from "./display";

describe("color bands (ported from oh-my-dashboard)", () => {
  test.each([
    [60, "success"],
    [59.9, "warning"],
    [20, "warning"],
    [19.9, "error"],
    [0, "error"],
  ] as const)("remaining %s → %s", (remaining, level) => {
    expect(remainingLevel(remaining)).toBe(level);
  });

  test.each([
    [100.01, "success"],
    [100, "warning"],
    [20, "warning"],
    [19.99, "error"],
  ] as const)("balance %s → %s", (total, level) => {
    expect(balanceLevel(total)).toBe(level);
  });
});

describe("barCells", () => {
  test.each([
    [62.5, 20, 13, 7],
    [0, 20, 0, 20],
    [100, 20, 20, 0],
    [150, 10, 10, 0],
    [-5, 10, 0, 10],
    // Anything above zero keeps at least one filled cell: an "empty" bar would read as exhausted.
    [2, 20, 1, 19],
  ])("remaining %s in %s cells → %s filled / %s empty", (remaining, width, filled, empty) => {
    expect(barCells(remaining, width)).toEqual({ filled, empty });
  });
});

describe("labels", () => {
  test("windows are labelled 5h / 7d / 30d", () => {
    expect(WINDOW_LABELS).toEqual({ "5h": "5h", weekly: "7d", monthly: "30d" });
    expect(BALANCE_LABEL).toBe("余额");
  });
});

describe("formatMoney", () => {
  test("known currencies get a symbol, unknown ones a prefixed code", () => {
    expect(formatMoney({ total: 1234.5, currency: "CNY" })).toBe("¥1,234.50");
    expect(formatMoney({ total: 3, currency: "USD" })).toBe("$3.00");
    expect(formatMoney({ total: 1, currency: "EUR" })).toBe("EUR 1.00");
  });
});

describe("formatPercent", () => {
  test.each([
    [67, false, "67%"],
    [62.5, false, "62%"],
    [19.9, false, "19%"],
    [99.7, false, "99%"],
    [100, false, "100%"],
    [105.2, false, "105%"],
    [-3, false, "0%"],
    [42, true, "~42%"],
  ] as const)("%s (stale %s) → %s", (remaining, stale, text) => {
    expect(formatPercent(remaining, stale)).toBe(text);
  });
});

describe("formatReset", () => {
  const epoch = Date.UTC(2026, 0, 1);
  const after = (ms: number) => new Date(epoch + ms).toISOString();
  const cases: Array<[string | null, number, string]> = [
    [null, epoch, ""],
    ["not a date", epoch, ""],
    [after(0), epoch, "即将重置"],
    [after(30_000), epoch, "1分钟后重置"],
    [after(30 * 60_000), epoch, "30分钟后重置"],
    [after(90 * 60_000), epoch, "1小时后重置"],
    [after(26 * 60 * 60_000), epoch, "1天2小时后重置"],
    [after(8 * 24 * 60 * 60_000), epoch, "8天后重置"],
  ];
  test.each(cases)("%s (now %s) → %s", (iso, now, text) => {
    expect(formatReset(iso, now)).toBe(text);
  });
});

describe("displayWidth", () => {
  test("counts CJK and full-width characters as two columns", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("当前 · Kimi")).toBe(11);
    expect(displayWidth("５h")).toBe(3);
  });
});

describe("formatClock", () => {
  test("pads hours and minutes in local time", () => {
    expect(formatClock(new Date(2026, 0, 2, 9, 5).getTime())).toBe("09:05");
    expect(formatClock(new Date(2026, 11, 31, 23, 59).getTime())).toBe("23:59");
  });
});

describe("orderRows", () => {
  const rows = [
    { providerIDs: ["opencode", "opencode-go"] },
    { providerIDs: ["kimi-code-plan-cn"] },
    { providerIDs: ["deepseek"] },
  ];

  test("moves the current provider's row to the front and leaves the rest in order", () => {
    expect(orderRows(rows, "deepseek").map((row) => row.providerIDs[0])).toEqual(["deepseek", "opencode", "kimi-code-plan-cn"]);
  });

  test("is a no-op for a merged row's second id, an unknown provider, or no selection", () => {
    expect(orderRows(rows, "opencode")).toEqual(rows);
    expect(orderRows(rows, "opencode-go").map((row) => row.providerIDs[0])).toEqual(["opencode", "kimi-code-plan-cn", "deepseek"]);
    expect(orderRows(rows, "openai")).toEqual(rows);
    expect(orderRows(rows, undefined)).toEqual(rows);
    expect(rows.map((row) => row.providerIDs[0])).toEqual(["opencode", "kimi-code-plan-cn", "deepseek"]);
  });
});
