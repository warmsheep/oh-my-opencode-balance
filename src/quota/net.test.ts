import { describe, expect, test } from "bun:test";

import { cleanText, friendlyRequestError, httpError, readJsonBody, toFiniteNumber, toIsoOrNull } from "./net";

describe("toIsoOrNull", () => {
  test("accepts epoch seconds, epoch ms and ISO strings", () => {
    expect(toIsoOrNull(1787400622)).toBe(new Date(1787400622_000).toISOString());
    expect(toIsoOrNull(1787400622272)).toBe(new Date(1787400622272).toISOString());
    expect(toIsoOrNull("2026-08-23T10:08:21Z")).toBe("2026-08-23T10:08:21.000Z");
  });

  test("null for small numbers, garbage strings and out-of-range years", () => {
    // Engines since ES2015 serialize such years as "+275760-…" instead of throwing.
    expect(toIsoOrNull(1_000)).toBeNull();
    expect(toIsoOrNull("not a date")).toBeNull();
    expect(toIsoOrNull(1e20)).toBeNull();
    expect(toIsoOrNull(null)).toBeNull();
  });
});

describe("toFiniteNumber", () => {
  test("numbers and numeric strings, else null", () => {
    expect(toFiniteNumber(12)).toBe(12);
    expect(toFiniteNumber(" 12.5 ")).toBe(12.5);
    expect(toFiniteNumber("")).toBeNull();
    expect(toFiniteNumber("abc")).toBeNull();
    expect(toFiniteNumber(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toFiniteNumber(true)).toBeNull();
  });
});

describe("readJsonBody", () => {
  test("parses JSON and reports empty or non-JSON bodies", async () => {
    expect(await readJsonBody(new Response('{"a":1}'))).toEqual({ a: 1 });
    await expect(readJsonBody(new Response("  "))).rejects.toThrow("接口返回了空响应");
    await expect(readJsonBody(new Response("<html>"))).rejects.toThrow("接口返回了无法解析的内容");
  });
});

describe("httpError", () => {
  test("adds the re-login hint only for 401 and 403", () => {
    expect(httpError(401).message).toBe("接口返回 HTTP 401（密钥可能已失效）");
    expect(httpError(403).message).toBe("接口返回 HTTP 403（密钥可能已失效）");
    expect(httpError(500).message).toBe("接口返回 HTTP 500");
  });
});

describe("friendlyRequestError", () => {
  test("reads the cause chain and passes API messages through", () => {
    const withCause = new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND api.kimi.com") });
    expect(friendlyRequestError(withCause)).toBe("网络不可用，请检查网络连接");
    expect(friendlyRequestError(new Error("接口错误：invalid key"))).toBe("接口错误：invalid key");
    expect(friendlyRequestError("boom")).toBe("boom");
    expect(friendlyRequestError(undefined)).toBe("undefined");
  });

  test("strips control characters and caps the length of whatever a server said", () => {
    expect(friendlyRequestError(new Error("bad \u001b[31mkey\nnext line"))).toBe("bad  [31mkey next line");
    expect(friendlyRequestError(new Error("x".repeat(500)))).toHaveLength(121);
  });
});

describe("cleanText", () => {
  test("replaces control characters, trims, and truncates with an ellipsis", () => {
    expect(cleanText("  a\u0000b\u007fc\u001b  ")).toBe("a b c");
    expect(cleanText("abcdef", 3)).toBe("abc…");
    expect(cleanText("abc", 3)).toBe("abc");
  });
});
