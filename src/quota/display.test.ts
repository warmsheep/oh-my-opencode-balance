import { describe, expect, test } from "bun:test";

import {
  BALANCE_LABEL,
  UNKNOWN_LABEL,
  UNKNOWN_PERCENT,
  WINDOW_LABELS,
  barCells,
  displayWidth,
  formatMoney,
  formatPercent,
  orderRows,
} from "./display";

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
  test("windows are labelled 5h / 7d / 30d, a balance 余额, an unreadable quota 额度 0%?", () => {
    expect(WINDOW_LABELS).toEqual({ "5h": "5h", weekly: "7d", monthly: "30d" });
    expect(BALANCE_LABEL).toBe("余额");
    expect([UNKNOWN_LABEL, UNKNOWN_PERCENT]).toEqual(["额度", "0%?"]);
  });
});

describe("formatPercent", () => {
  test.each([
    [67, "67%"],
    [62.5, "62%"],
    [19.9, "19%"],
    [99.7, "99%"],
    [100, "100%"],
    [105.2, "105%"],
    [-3, "0%"],
    [0.4, "0%"],
  ] as const)("%s → %s", (remaining, text) => {
    expect(formatPercent(remaining)).toBe(text);
  });
});

describe("formatMoney", () => {
  test("known currencies get a symbol, unknown ones a prefixed code", () => {
    expect(formatMoney({ total: 1234.5, currency: "CNY" })).toBe("¥1,234.50");
    expect(formatMoney({ total: 3, currency: "USD" })).toBe("$3.00");
    expect(formatMoney({ total: 1, currency: "EUR" })).toBe("EUR 1.00");
  });
});

describe("displayWidth", () => {
  test("counts CJK and full-width characters as two columns", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("当前 · Kimi")).toBe(11);
    expect(displayWidth("５h")).toBe(3);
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
