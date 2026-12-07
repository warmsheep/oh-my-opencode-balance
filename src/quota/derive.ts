import type { QuotaWindow, WindowKind } from "./types";

/** Canonical window order: 5h → weekly → monthly. */
export const WINDOW_ORDER: readonly WindowKind[] = ["5h", "weekly", "monthly"];

/**
 * Remaining percent for display: prefer the API-provided value, else 100 − usedPercent (one
 * decimal); null when both are unknown — never a fabricated number.
 */
export function remainingPercent(window: QuotaWindow): number | null {
  return (
    window.remainingPercent ??
    (window.usedPercent !== null ? Math.round((100 - window.usedPercent) * 10) / 10 : null)
  );
}

/** The same windows in canonical 5h → 7d → 30d order. */
export function orderWindows(windows: readonly QuotaWindow[]): QuotaWindow[] {
  return WINDOW_ORDER.flatMap((kind) => windows.filter((window) => window.kind === kind));
}
