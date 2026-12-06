/**
 * Transport helpers shared by every adapter (ported from oh-my-dashboard's quotaService):
 * one place for body decoding and for mapping transport failures to friendly messages,
 * so a half-broken connection never leaks a raw "Unexpected end of JSON input".
 */

/** Friendly message for timeout/abort-class transport failures. */
export const TIMEOUT_MESSAGE = "网络请求超时，请检查网络连接";
/** Friendly message for unreachable-network transport failures (DNS, refused/reset connections). */
export const UNAVAILABLE_MESSAGE = "网络不可用，请检查网络连接";

/**
 * The slice of `fetch` the adapters use. Not `typeof fetch`: that type drags in
 * runtime-specific members (Bun's `preconnect`), which plain test doubles cannot satisfy.
 */
export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** How an adapter reaches the network: an injectable fetch and the per-request timeout. */
export interface Net {
  fetch: Fetch;
  timeoutMs: number;
}

/**
 * Read a JSON response body defensively: an empty or truncated body must surface as a
 * friendly message instead of undici's raw SyntaxError.
 */
export async function readJsonBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text.trim() === "") {
    throw new Error("接口返回了空响应");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("接口返回了无法解析的内容");
  }
}

/** `接口返回 HTTP <status>`，with a re-login hint for the statuses that usually mean a dead key. */
export function httpError(status: number): Error {
  const hint = status === 401 || status === 403 ? "（密钥可能已失效）" : "";
  return new Error(`接口返回 HTTP ${status}${hint}`);
}

/**
 * Display text for anything a vendor or a server said: control characters are replaced
 * (a stray ESC or newline must never reach the terminal or break a card's layout) and the
 * length is capped.
 */
export function cleanText(value: string, max = 120): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
}

/**
 * Map transport-level failures (timeout/abort, DNS, refused/reset connections) to friendly
 * messages. API-level messages (HTTP codes, envelope errors, readJsonBody) pass through.
 */
export function friendlyRequestError(error: unknown): string {
  if (!(error instanceof Error)) {
    return cleanText(String(error));
  }
  const text = `${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`;
  if (error.name === "TimeoutError" || error.name === "AbortError" || /timeout/i.test(text)) {
    return TIMEOUT_MESSAGE;
  }
  if (
    /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|EPIPE|EPROTO|UND_ERR|terminated/i.test(
      text,
    )
  ) {
    return UNAVAILABLE_MESSAGE;
  }
  return cleanText(error.message);
}

/** Narrow an unknown JSON value to a record; arrays and scalars become `{}`. */
export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Finite number from a JSON number or numeric string; null for anything else. */
export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** `part / whole` in percent with one decimal; null when either side is missing or `whole` is not positive. */
export function percent(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || !Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) {
    return null;
  }
  return Math.round((part / whole) * 1000) / 10;
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

/**
 * Normalize a timestamp (epoch seconds, epoch ms, or ISO string) to ISO. Engines since ES2015
 * serialize out-of-range years as "+100205-…" instead of throwing, so both garbage forms —
 * NaN and extended years — must yield null rather than reach the panel.
 */
export function toIsoOrNull(value: unknown): string | null {
  const num = toFiniteNumber(value);
  if (num !== null && num > 1_000_000_000) {
    return isoOrNull(new Date(num > 1e12 ? num : num * 1000));
  }
  if (typeof value === "string") {
    return isoOrNull(new Date(value));
  }
  return null;
}

function isoOrNull(date: Date): string | null {
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  try {
    const iso = date.toISOString();
    return iso.startsWith("+") || iso.startsWith("-") ? null : iso;
  } catch {
    return null;
  }
}
