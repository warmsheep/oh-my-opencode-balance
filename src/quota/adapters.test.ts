import { describe, expect, test } from "bun:test";

import { fetchDeepSeek, fetchGlm, fetchKimi, fetchMinimax, fetchMinimaxGlobal, fetchMimo, fetchOpencodeGo } from "./adapters";
import { type Fetch, type Net } from "./net";

const net = (fetchFn: Fetch): Net => ({ fetch: fetchFn, timeoutMs: 1_000 });

const jsonRes = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

/** A net whose every request answers with the given JSON body. */
const respond = (body: unknown, init?: ResponseInit) => net(() => Promise.resolve(jsonRes(body, init)));

describe("fetchKimi", () => {
  test("maps usage→weekly, limits[] windows, totalQuota→monthly, the plan level; dedupes kinds", async () => {
    const result = await fetchKimi(
      respond({
        usage: { limit: "100", used: "28", remaining: "72", resetTime: "2026-08-23T10:08:21Z" },
        limits: [
          {
            window: { duration: 5, timeUnit: "TIME_UNIT_HOUR" },
            detail: { limit: "50", remaining: "10", resetTime: "2026-08-23T08:00:00Z" },
          },
          // A second weekly window loses against the usage block.
          { window: { duration: 7, timeUnit: "TIME_UNIT_DAY" }, detail: { limit: "1000", remaining: "900" } },
        ],
        totalQuota: { limit: "1000", used: "400", remaining: "600", resetTime: "2026-09-01T00:00:00Z" },
        user: { membership: { level: "LEVEL_ADVANCED" } },
      }),
      "key",
    );
    expect(result.plan).toBe("Allegro");
    expect(result.windows.map((window) => window.kind)).toEqual(["weekly", "5h", "monthly"]);
    expect(result.windows[0]).toMatchObject({
      remainingPercent: 72,
      usedPercent: 28,
      used: 28,
      limit: 100,
      remaining: 72,
      resetAt: "2026-08-23T10:08:21.000Z",
    });
    // `used` absent → limit − remaining.
    expect(result.windows[1]).toMatchObject({ remainingPercent: 20, usedPercent: 80, used: 40 });
    expect(result.windows[2]).toMatchObject({ remainingPercent: 60, usedPercent: 40 });
  });

  test("an unknown plan level degrades to its bare lowercase name", async () => {
    const result = await fetchKimi(respond({ usage: {}, limits: [], user: { membership: { level: "LEVEL_DUO" } } }), "k");
    expect(result.plan).toBe("duo");
    expect(result.windows).toEqual([]);
  });

  test("never fabricates 100% remaining when the weekly limit is zero", async () => {
    const result = await fetchKimi(respond({ usage: { limit: 0, used: null, remaining: 25 }, limits: [] }), "k");
    expect(result.windows).toHaveLength(1);
    expect(result.windows[0]).toMatchObject({ kind: "weekly", remainingPercent: null, usedPercent: null });
  });

  test("remaining above the limit derives 0% used, never a negative share", async () => {
    const result = await fetchKimi(respond({ usage: { limit: "100", remaining: "105" }, limits: [] }), "k");
    expect(result.windows[0]).toMatchObject({ kind: "weekly", remainingPercent: 105, usedPercent: 0 });
  });

  test("an absurd plan level is cut to a display-friendly length", async () => {
    const result = await fetchKimi(respond({ usage: {}, limits: [], user: { membership: { level: `LEVEL_${"x".repeat(60)}` } } }), "k");
    expect(result.plan).toBe(`${"x".repeat(40)}…`);
  });

  test("sends the key as x-api-key and reports non-2xx with a re-login hint", async () => {
    let headers: HeadersInit | undefined;
    const n = net((_url, init) => {
      headers = init?.headers as HeadersInit | undefined;
      return Promise.resolve(new Response(null, { status: 401 }));
    });
    await expect(fetchKimi(n, "k")).rejects.toThrow("接口返回 HTTP 401（密钥可能已失效）");
    expect((headers as Record<string, string>)["x-api-key"]).toBe("k");
  });
});

describe("fetchGlm", () => {
  test("maps TOKENS_LIMIT rows by unit, ignores other limit types, resets from epoch ms", async () => {
    const result = await fetchGlm(
      respond({
        code: 200,
        data: {
          level: "lite",
          limits: [
            { type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 2, nextResetTime: 1787400622272 },
            { type: "TOKENS_LIMIT", unit: 6, number: 1, percentage: 9, nextResetTime: 1787400622272 },
            { type: "TOKENS_LIMIT", unit: 1, number: 30, percentage: 40, nextResetTime: 1787400622272 },
            { type: "TOKENS_LIMIT", unit: 1, number: 10, percentage: 99 },
            { type: "TIME_LIMIT", unit: 3, number: 5, percentage: 99 },
          ],
        },
      }),
      "k",
    );
    expect(result.plan).toBe("lite");
    expect(result.windows.map((window) => [window.kind, window.remainingPercent])).toEqual([
      ["5h", 98],
      ["weekly", 91],
      ["monthly", 60],
    ]);
    expect(result.windows[0]?.resetAt).toBe(new Date(1787400622272).toISOString());
  });

  test("an envelope error becomes 接口错误", async () => {
    await expect(fetchGlm(respond({ success: false, msg: "invalid key" }), "k")).rejects.toThrow(
      "接口错误：invalid key",
    );
    await expect(fetchGlm(respond({ code: 401 }), "k")).rejects.toThrow("接口错误：code 401");
  });

  // Deliberate difference from oh-my-dashboard, which prints the bare status: 401/403 on a
  // quota endpoint almost always means the stored key was revoked.
  test("a vendor message is shown without control characters", async () => {
    await expect(fetchGlm(respond({ success: false, msg: "bad\nkey\u001b[31m" }), "k")).rejects.toThrow("接口错误：bad key [31m");
    // Only a numeric non-200 code is an envelope error, exactly as in the reference.
    await expect(fetchGlm(respond({ code: 500 }), "k")).rejects.toThrow("接口错误：code 500");
    expect((await fetchGlm(respond({ code: "boom" }), "k")).windows).toEqual([]);
    expect((await fetchGlm(respond({ data: { level: "pro\u001b[0m", limits: [] } }), "k")).plan).toBe("pro [0m");
  });

  test("empty or non-JSON bodies become friendly messages", async () => {
    await expect(fetchGlm(net(() => Promise.resolve(new Response(""))), "k")).rejects.toThrow("接口返回了空响应");
    await expect(
      fetchGlm(net(() => Promise.resolve(new Response("<html>gateway error</html>"))), "k"),
    ).rejects.toThrow("接口返回了无法解析的内容");
  });
});

describe("fetchMinimax", () => {
  const body = {
    model_remains: [
      // The video category keeps a quota of its own: it must not pass for coding usage.
      { model_name: "video", current_interval_remaining_percent: 1, current_weekly_remaining_percent: 2 },
      {
        model_name: "general",
        start_time: 1780279200000,
        end_time: 1780297200000,
        current_interval_status: 1,
        current_interval_remaining_percent: 37.5,
        current_weekly_remaining_percent: 80,
        weekly_end_time: 1780668000000,
        interval_boost_permille: 1000,
      },
    ],
    base_resp: { status_code: 0, status_msg: "" },
  };

  test("maps the general category's interval and weekly remaining percent; resets from epoch ms", async () => {
    expect(await fetchMinimax(respond(body), "k")).toEqual({
      plan: null,
      balance: null,
      windows: [
        {
          kind: "5h",
          usedPercent: 62.5,
          remainingPercent: 37.5,
          used: null,
          limit: null,
          remaining: null,
          resetAt: new Date(1780297200000).toISOString(),
        },
        {
          kind: "weekly",
          usedPercent: 20,
          remainingPercent: 80,
          used: null,
          limit: null,
          remaining: null,
          resetAt: new Date(1780668000000).toISOString(),
        },
      ],
    });
  });

  // As seen live from a key without a subscription: HTTP 200, the failure only in the body.
  test("a non-zero base_resp status is an error, not a plan without data", async () => {
    await expect(
      fetchMinimax(respond({ model_remains: null, base_resp: { status_code: 2062, status_msg: "no active subscription" } }), "k"),
    ).rejects.toThrow("接口错误：no active subscription");
    await expect(fetchMinimax(respond({ base_resp: { status_code: 1004 } }), "k")).rejects.toThrow("接口错误：status 1004");
  });

  test("a window without a usable percent is left out; an empty success has no windows", async () => {
    const partial = await fetchMinimax(respond({ ...body, model_remains: [{ model_name: "general", current_weekly_remaining_percent: "55" }] }), "k");
    expect(partial.windows).toEqual([expect.objectContaining({ kind: "weekly", remainingPercent: 55, usedPercent: 45, resetAt: null })]);
    expect(await fetchMinimax(respond({ model_remains: null, base_resp: { status_code: 0 } }), "k")).toEqual({
      plan: null,
      windows: [],
      balance: null,
    });
  });

  test("sends the key as Bearer: the CN plan to minimaxi.com, the international plan to minimax.io", async () => {
    const seen: string[] = [];
    let headers: Record<string, string> | undefined;
    const n = net((url, init) => {
      seen.push(String(url));
      headers = init?.headers as Record<string, string>;
      return Promise.resolve(jsonRes(body));
    });
    await fetchMinimax(n, "k");
    await fetchMinimaxGlobal(n, "k");
    expect(seen).toEqual(["https://www.minimaxi.com/v1/token_plan/remains", "https://www.minimax.io/v1/token_plan/remains"]);
    expect(headers?.Authorization).toBe("Bearer k");
  });
});

describe("fetchDeepSeek", () => {
  test("picks CNY, else the first entry", async () => {
    const cny = await fetchDeepSeek(
      respond({ balance_infos: [{ currency: "USD", total_balance: "3.5" }, { currency: "CNY", total_balance: "110.2" }] }),
      "k",
    );
    expect(cny).toEqual({ plan: null, windows: [], balance: { total: 110.2, currency: "CNY" } });
    const usd = await fetchDeepSeek(respond({ balance_infos: [{ currency: "USD", total_balance: "3.5" }] }), "k");
    expect(usd.balance).toEqual({ total: 3.5, currency: "USD" });
  });

  // oh-my-dashboard prints the bare status; the re-login hint here is a deliberate addition.
  test("a revoked key is reported with a re-login hint", async () => {
    await expect(fetchDeepSeek(net(() => Promise.resolve(new Response(null, { status: 401 }))), "k")).rejects.toThrow(
      "接口返回 HTTP 401（密钥可能已失效）",
    );
  });

  test("no parsable balance is an error", async () => {
    await expect(fetchDeepSeek(respond({ balance_infos: [] }), "k")).rejects.toThrow("接口未返回可解析的余额数据");
    await expect(fetchDeepSeek(respond({ balance_infos: [{ currency: "CNY" }] }), "k")).rejects.toThrow(
      "接口未返回可解析的余额数据",
    );
  });
});

describe("fetchOpencodeGo", () => {
  test("maps rolling/weekly/monthly meters and skips missing ones", async () => {
    const result = await fetchOpencodeGo(
      respond({ usage: { rolling: { percent: 7, resetsAt: "2026-08-25T00:00:00Z" }, monthly: { percent: 55.5 } } }),
      "k",
    );
    expect(result.windows).toEqual([
      {
        kind: "5h",
        usedPercent: 7,
        remainingPercent: 93,
        used: null,
        limit: null,
        remaining: null,
        resetAt: "2026-08-25T00:00:00.000Z",
      },
      {
        kind: "monthly",
        usedPercent: 55.5,
        remainingPercent: 44.5,
        used: null,
        limit: null,
        remaining: null,
        resetAt: null,
      },
    ]);
  });

  test("403 is a workspace without Go: no windows and no error", async () => {
    const result = await fetchOpencodeGo(net(() => Promise.resolve(new Response(null, { status: 403 }))), "k");
    expect(result).toEqual({ plan: null, windows: [], balance: null });
  });

  test("other failures are reported", async () => {
    await expect(
      fetchOpencodeGo(net(() => Promise.resolve(new Response("", { status: 500 }))), "k"),
    ).rejects.toThrow("接口返回 HTTP 500");
  });
});

describe("fetchMimo", () => {
  const mimoNet = (routes: Record<string, unknown>, seen: { paths: string[]; cookies: string[] }) =>
    net((url, init) => {
      const pathname = new URL(String(url)).pathname;
      seen.paths.push(pathname);
      seen.cookies.push((init?.headers as Record<string, string>).Cookie);
      const route = routes[pathname];
      return Promise.resolve(
        typeof route === "number" ? new Response(null, { status: route }) : jsonRes(route ?? {}),
      );
    });

  test("reads balance, monthly plan usage and plan code with the dashboard cookie", async () => {
    const seen = { paths: [] as string[], cookies: [] as string[] };
    const result = await fetchMimo(
      mimoNet(
        {
          "/api/v1/balance": { code: 0, data: { balance: "12.5", currency: "CNY" } },
          "/api/v1/tokenPlan/detail": { data: { planCode: "mimo-pro", currentPeriodEnd: "2026-09-01T00:00:00Z" } },
          "/api/v1/tokenPlan/usage": { data: { monthUsage: { items: [{ used: "40", limit: "100", percent: 40 }] } } },
        },
        seen,
      ),
      "a=1; b=2",
    );
    expect(seen.paths).toEqual(["/api/v1/balance", "/api/v1/tokenPlan/detail", "/api/v1/tokenPlan/usage"]);
    expect(seen.cookies).toEqual(["a=1; b=2", "a=1; b=2", "a=1; b=2"]);
    expect(result).toMatchObject({
      plan: "mimo-pro",
      balance: { total: 12.5, currency: "CNY" },
      windows: [
        {
          kind: "monthly",
          usedPercent: 40,
          remainingPercent: 60,
          used: 40,
          limit: 100,
          remaining: 60,
          resetAt: "2026-09-01T00:00:00.000Z",
        },
      ],
    });
  });

  test("the plan endpoints are optional: their failure leaves balance-only data", async () => {
    const result = await fetchMimo(
      mimoNet({ "/api/v1/balance": { data: { balance: 1, currency: "USD" } }, "/api/v1/tokenPlan/detail": 500 }, {
        paths: [],
        cookies: [],
      }),
      "c",
    );
    expect(result).toEqual({ plan: null, windows: [], balance: { total: 1, currency: "USD" } });
  });

  test("a network failure is not mistaken for an expired cookie", async () => {
    await expect(fetchMimo(net(() => Promise.reject(new TypeError("fetch failed"))), "c")).rejects.toThrow("fetch failed");
  });

  test("only a string period end becomes a reset time", async () => {
    const result = await fetchMimo(
      mimoNet(
        {
          "/api/v1/balance": { data: { balance: 1, currency: "CNY" } },
          "/api/v1/tokenPlan/detail": { data: { currentPeriodEnd: 1787400622272 } },
          "/api/v1/tokenPlan/usage": { data: { monthUsage: { items: [{ used: 1, limit: 2, percent: 50 }] } } },
        },
        { paths: [], cookies: [] },
      ),
      "c",
    );
    expect(result.windows[0]?.resetAt).toBeNull();
  });

  test("an expired cookie is reported with a hint", async () => {
    await expect(
      fetchMimo(mimoNet({ "/api/v1/balance": 403 }, { paths: [], cookies: [] }), "c"),
    ).rejects.toThrow("接口返回 HTTP 403（Cookie 可能已过期）");
    await expect(
      fetchMimo(mimoNet({ "/api/v1/balance": { code: 401 } }, { paths: [], cookies: [] }), "c"),
    ).rejects.toThrow("接口返回 code 401（Cookie 可能已过期）");
  });
});

describe("transport failures", () => {
  test("propagate unchanged: the service is the one place that maps them to friendly text", async () => {
    const failed = net(() => Promise.reject(new TypeError("fetch failed")));
    await expect(fetchDeepSeek(failed, "k")).rejects.toThrow("fetch failed");
  });
});
