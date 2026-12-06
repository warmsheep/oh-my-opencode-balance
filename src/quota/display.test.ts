import { describe, expect, test } from "bun:test";

import {
  BALANCE_LABEL,
  WINDOW_LABELS,
  barCells,
  clip,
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
  test("windows are labelled 5h / 7d / 30d", () => {
    expect(WINDOW_LABELS).toEqual({ "5h": "5h", weekly: "7d", monthly: "30d" });
    expect(BALANCE_LABEL).toBe("余额");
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

describe("displayWidth", () => {
  test("counts CJK and full-width characters as two columns", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("当前 · Kimi")).toBe(11);
    expect(displayWidth("５h")).toBe(3);
  });
});

describe("clip", () => {
  test("leaves short text alone and cuts long text at the end with an ellipsis", () => {
    expect(clip("接口返回 HTTP 401", 20)).toBe("接口返回 HTTP 401");
    // 26 columns, 25 for the kept text: "接口返回 HTTP 401（Cookie" is exactly 25.
    expect(clip("接口返回 HTTP 401（Cookie 可能已过期）", 26)).toBe("接口返回 HTTP 401（Cookie…");
    expect(clip("网络请求超时，请检查网络连接", 26)).toBe("网络请求超时，请检查网络…");
    expect(clip("", 4)).toBe("");
  });
});

describe("formatMoney", () => {
  test("known currencies get a symbol, unknown ones a prefixed code", () => {
    expect(formatMoney({ total: 1234.5, currency: "CNY" })).toBe("¥1,234.50");
    expect(formatMoney({ total: 3, currency: "USD" })).toBe("$3.00");
    expect(formatMoney({ total: 1, currency: "EUR" })).toBe("EUR 1.00");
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
