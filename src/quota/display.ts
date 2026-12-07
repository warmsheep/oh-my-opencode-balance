/**
 * Pure display helpers for the sidebar block: bar math, number formatting and display widths.
 */
import type { Balance, WindowKind } from "./types";

/** Row labels — the three windows always shown in this order, plus the balance row. */
export const WINDOW_LABELS: Record<WindowKind, string> = { "5h": "5h", weekly: "7d", monthly: "30d" };
export const BALANCE_LABEL = "余额";
/** What a provider shows when its quota could not be read — a failed request, or no usable data. */
export const UNKNOWN_LABEL = "额度";
export const UNKNOWN_PERCENT = "0%?";
/**
 * The show/hide mark between a provider's status glyph and its name, telling what a click
 * does, as the header's arrow does: `-` on a provider the collapsed block lists (click to hide
 * it), `+` on a hidden one (click to show it).
 */
export const HIDE_MARK = "-";
export const SHOW_MARK = "+";

/**
 * A bar is one block glyph used twice: the remaining quota in the darker gray, the spent
 * part in a lighter one (see `paletteOf`). The glyph covers three quarters of the cell
 * height — a little less than the text — so the quarter left free above every bar keeps
 * stacked rows from merging into one slab. Terminal cells cannot be drawn at arbitrary
 * heights: eighths of a row are the only steps.
 */
export const BAR_BLOCK = "▆";

/**
 * How many cells of a `width`-cell bar are filled for a remaining percentage (clamped to 0–100).
 * Anything above zero keeps one filled cell: a visually empty bar would read as exhausted.
 */
export function barCells(remaining: number, width: number): { filled: number; empty: number } {
  const clamped = Math.max(0, Math.min(100, remaining));
  const filled = clamped === 0 ? 0 : Math.max(1, Math.round((clamped / 100) * width));
  return { filled, empty: Math.max(0, width - filled) };
}

/**
 * Whole-percent text, rounded down: 19.9% must not read as "20%" while it is nearly spent,
 * and 99.7% must never claim a full window.
 */
export function formatPercent(remaining: number): string {
  return `${Math.floor(Math.max(0, remaining))}%`;
}

const CURRENCY_SYMBOLS: Record<string, string> = { CNY: "¥", USD: "$" };

/** `¥1,234.00`; unknown ISO codes fall back to a prefixed code (`EUR 1,234.00`). */
export function formatMoney({ total, currency }: Balance): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const amount = total.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${symbol}${amount}`;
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

/**
 * The same rows in display order. By default the one speaking for `providerID` comes first and
 * the rest keep their order. A saved `order` (row ids, as left by dragging the blocks) replaces
 * that default, the current provider's row included; rows it does not list come last.
 * shortcut: rows are ranked by `id`, so two rows of one adapter (say `opencode` and `opencode-go`
 * on different keys) keep their relative order; give rows a unique key when that must change.
 */
export function orderRows<Row extends { id: string; providerIDs: readonly string[] }>(
  rows: readonly Row[],
  providerID: string | undefined,
  order: readonly string[] = [],
): Row[] {
  const index = providerID === undefined ? -1 : rows.findIndex((row) => row.providerIDs.includes(providerID));
  const current = index <= 0 ? [...rows] : [rows[index], ...rows.filter((_, position) => position !== index)];
  const rank = (id: string): number => (order.includes(id) ? order.indexOf(id) : order.length);
  // The sort is stable: rows of one rank keep their default order.
  return current.sort((a, b) => rank(a.id) - rank(b.id));
}
