/**
 * Pure display helpers for the panel: color bands, bar math and number/time formatting.
 * The color bands are ported from oh-my-dashboard so both tools grade the same numbers alike.
 */
import type { Balance, WindowKind } from "./types";

export type Level = "success" | "warning" | "error";

/** Remaining-percent band: ≥60 green, 20–60 yellow, <20 red. */
export function remainingLevel(remaining: number): Level {
  return remaining >= 60 ? "success" : remaining >= 20 ? "warning" : "error";
}

/** Balance band for absolute amounts: >100 green, 20–100 yellow, <20 red. */
export function balanceLevel(total: number): Level {
  return total > 100 ? "success" : total >= 20 ? "warning" : "error";
}

/** Row labels — the three windows the panel always shows in this order, plus the balance row. */
export const WINDOW_LABELS: Record<WindowKind, string> = { "5h": "5h", weekly: "7d", monthly: "30d" };
export const BALANCE_LABEL = "余额";

export const BAR_FILLED = "█";
export const BAR_EMPTY = "░";

/**
 * How many cells of a `width`-cell bar are filled for a remaining percentage (clamped to 0–100).
 * Anything above zero keeps one filled cell: a visually empty bar would read as exhausted.
 */
export function barCells(remaining: number, width: number): { filled: number; empty: number } {
  const clamped = Math.max(0, Math.min(100, remaining));
  const filled = clamped === 0 ? 0 : Math.max(1, Math.round((clamped / 100) * width));
  return { filled, empty: Math.max(0, width - filled) };
}

const CURRENCY_SYMBOLS: Record<string, string> = { CNY: "¥", USD: "$" };

/** `¥1,234.00`; unknown ISO codes fall back to a prefixed code (`EUR 1,234.00`). */
export function formatMoney({ total, currency }: Balance): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const amount = total.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${symbol}${amount}`;
}

/**
 * Whole-percent text, rounded down: 19.9% must not read as "20%" while it is graded red,
 * and 99.7% must never claim a full window.
 */
export function formatPercent(remaining: number, stale = false): string {
  return `${stale ? "~" : ""}${Math.floor(Math.max(0, remaining))}%`;
}

/** Relative reset time ("3小时后重置"); "" when unknown, "即将重置" when the timestamp has passed. */
export function formatReset(iso: string | null, nowMs: number): string {
  if (iso === null) {
    return "";
  }
  const diff = new Date(iso).getTime() - nowMs;
  if (!Number.isFinite(diff)) {
    return "";
  }
  if (diff <= 0) {
    return "即将重置";
  }
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) {
    return `${Math.max(minutes, 1)}分钟后重置`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}小时后重置`;
  }
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}天${hours % 24}小时后重置` : `${days}天后重置`;
}

const WIDE_CHAR = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|[\u3000-\u303F\uFF00-\uFFEF]/u;

/** Columns a string occupies in a terminal: CJK and full-width characters take two. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    width += WIDE_CHAR.test(character) ? 2 : 1;
  }
  return width;
}

/** Local `HH:mm` clock for the "updated at" caption. */
export function formatClock(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The same rows with the one speaking for `providerID` moved to the front (order otherwise kept). */
export function orderRows<Row extends { providerIDs: readonly string[] }>(
  rows: readonly Row[],
  providerID: string | undefined,
): Row[] {
  const index = providerID === undefined ? -1 : rows.findIndex((row) => row.providerIDs.includes(providerID));
  if (index <= 0) {
    return [...rows];
  }
  return [rows[index], ...rows.filter((_, position) => position !== index)];
}
