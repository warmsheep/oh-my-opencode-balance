/**
 * The sidebar block: a header row that toggles between the current provider and every
 * provider, with a refresh button at its right edge, above one compact block per provider.
 * It sits in the session sidebar next to the other plugins' blocks — plain single-row text,
 * no frame of its own — and is therefore on screen for as long as the sidebar is.
 *
 * Only neutral grays are used: the default text color, the theme's muted gray, and a lighter
 * gray derived from it for the spent part of a bar. State is told apart by glyphs (▸ current, • normal,
 * · no data, ! failed) and by `0%?`, never by color. Providers that cannot be queried are
 * simply not listed; failure reasons are never shown.
 */
import type { ResolvedTheme } from "@opencode/theme/tui";
import { MouseButton, RGBA, type MouseEvent } from "@opentui/core";
import { For, Show, createMemo, onCleanup } from "solid-js";

import type { CurrentModel } from "./current";
import {
  BALANCE_LABEL,
  BAR_BLOCK,
  UNKNOWN_LABEL,
  UNKNOWN_PERCENT,
  WINDOW_LABELS,
  barCells,
  formatMoney,
  formatPercent,
  orderRows,
} from "./quota/display";
import { remainingPercent } from "./quota/derive";
import type { ProviderQuota } from "./quota/types";
import type { BalanceStore } from "./store";

/** Quota is re-read this often while the block is on screen. */
const REFRESH_INTERVAL_MS = 60_000;
/** A remount (session switch, sidebar toggle) does not re-read sooner than this after the last round. */
const REMOUNT_REFRESH_MIN_AGE_MS = 10_000;
/** Indent of a provider's rows below its name row. */
const ROW_INDENT = 2;
/** "5h", "7d", "30d", "余额" and "额度" (two double-width glyphs) followed by one space. */
const LABEL_WIDTH = 5;
/** "~100%" right-aligned behind one space. */
const PERCENT_WIDTH = 6;
/**
 * The session sidebar is 42 columns wide; after its 4 columns of horizontal padding and the
 * slot's 1, this block owns 37. A row spends 13 on indent, label and percent — the bar takes
 * the remaining 24, so a row fills the block exactly.
 */
const BAR_WIDTH = 37 - ROW_INDENT - LABEL_WIDTH - PERCENT_WIDTH;
/** The bar of a provider whose quota could not be read: nothing filled. */
const UNKNOWN_CELLS = barCells(0, BAR_WIDTH);

/** The only colors the block uses: the default text color, the theme's gray, and a lighter gray derived from it. */
export interface Palette {
  text: RGBA;
  muted: RGBA;
  track: RGBA;
}

/**
 * `color` moved halfway toward `background`: the same gray with less of it in it. Unlike a
 * theme's separate "faint" token (which may equal the muted one) this is always visibly
 * lighter than `color` against the surface behind it, on dark and light themes alike.
 */
export function lighten(color: RGBA, background: RGBA): RGBA {
  const [r, g, b, a] = color.toInts();
  const [br, bg, bb] = background.toInts();
  return RGBA.fromInts(Math.round((r + br) / 2), Math.round((g + bg) / 2), Math.round((b + bb) / 2), a);
}

/** The sidebar paints `theme.background.raised.base` behind the block; bars are measured against it. */
export function paletteOf(theme: ResolvedTheme): Palette {
  const muted = theme.text.muted;
  return { text: theme.text.base, muted, track: lighten(muted, theme.background.raised.base) };
}

/** Mouse activation for the header and the refresh button: primary button only. */
const activate = (action: () => void) => (event: MouseEvent) => {
  if (event.button === MouseButton.LEFT) {
    action();
  }
};

export function QuotaSidebar(props: {
  store: BalanceStore;
  current: () => CurrentModel | undefined;
  theme: () => ResolvedTheme;
  /** True lists every provider; false only the one in use. */
  expanded: () => boolean;
  toggle: () => void;
  /** Subscribe to server announcements about connected providers; returns the unsubscribe function. */
  watch: (handler: () => void) => () => void;
}) {
  const store = props.store;
  const timer = setInterval(() => void store.refresh(), REFRESH_INTERVAL_MS);
  onCleanup(() => clearInterval(timer));
  // A location that was still booting reports an empty catalog at first; re-read as soon as
  // the server announces the real one (or a newly connected credential).
  onCleanup(props.watch(() => void store.refresh()));
  void store.refresh(REMOUNT_REFRESH_MIN_AGE_MS);

  const palette = createMemo(() => paletteOf(props.theme()));
  const currentProviderID = () => props.current()?.providerID;
  const speaksFor = (row: ProviderQuota, id: string | undefined): boolean =>
    id !== undefined && row.providerIDs.includes(id);
  const allRows = createMemo(() => orderRows(store.rows(), currentProviderID()));
  // Collapsed: only the block of the provider in use (the first one, when it exists).
  const visibleRows = createMemo(() => {
    const all = allRows();
    if (props.expanded()) {
      return all;
    }
    return all.length > 0 && speaksFor(all[0], currentProviderID()) ? [all[0]] : [];
  });
  const busy = () => {
    if (store.updatedAt() === null) {
      return store.loading() ? "查询中…" : "";
    }
    return store.loading() ? "刷新中" : "";
  };
  const nothingConnected = () =>
    store.updatedAt() !== null &&
    !store.loading() &&
    store.rows().length === 0 &&
    store.unsupported().length === 0 &&
    store.readError() === null;
  // Collapsed and the model's provider has no quota row: say so instead of showing nothing
  // under the header.
  const currentUnsupported = () =>
    !props.expanded() &&
    currentProviderID() !== undefined &&
    !allRows().some((row) => speaksFor(row, currentProviderID()));

  return (
    <box flexDirection="column">
      <box flexDirection="row" width="100%" justifyContent="space-between" alignItems="center">
        <box flexDirection="row" onMouseUp={activate(props.toggle)}>
          <text fg={palette().text} width={2} flexShrink={0} wrapMode="none">
            {props.expanded() ? "▾ " : "▸ "}
          </text>
          <text fg={palette().text} wrapMode="none">
            额度与余额
          </text>
        </box>
        <box flexDirection="row" gap={1} alignItems="center">
          <Show when={busy() !== ""}>
            <text fg={palette().muted} wrapMode="none">
              {busy()}
            </text>
          </Show>
          <text fg={palette().muted} onMouseUp={activate(() => void store.refresh())}>
            ↻
          </text>
        </box>
      </box>
      {/* Not even the list of connected providers could be read: one nameless "0%?" row. */}
      <Show when={store.readError() !== null}>
        <QuotaRow label={UNKNOWN_LABEL} cells={UNKNOWN_CELLS} percent={UNKNOWN_PERCENT} palette={palette()} />
      </Show>
      <Show when={nothingConnected()}>
        <text fg={palette().muted}>未检测到已连接的供应商</text>
      </Show>
      <For each={visibleRows()}>
        {(quota) => <ProviderBlock quota={quota} current={speaksFor(quota, currentProviderID())} palette={palette()} />}
      </For>
      <Show when={currentUnsupported()}>
        <text fg={palette().muted}>当前供应商无额度信息</text>
      </Show>
    </box>
  );
}

/** One quota line under a provider name: a label, a gray bar (darker where quota remains) and a right-aligned percent. */
function QuotaRow(props: { label: string; cells: { filled: number; empty: number }; percent: string; palette: Palette }) {
  return (
    <box flexDirection="row" paddingLeft={ROW_INDENT}>
      <text fg={props.palette.muted} width={LABEL_WIDTH} flexShrink={0} wrapMode="none">
        {props.label}
      </text>
      {/* One text with two spans: an empty stand-alone text would still occupy a column. */}
      <text flexShrink={0} wrapMode="none">
        <span style={{ fg: props.palette.muted }}>{BAR_BLOCK.repeat(props.cells.filled)}</span>
        <span style={{ fg: props.palette.track }}>{BAR_BLOCK.repeat(props.cells.empty)}</span>
      </text>
      <text fg={props.palette.text} width={PERCENT_WIDTH} flexShrink={0} wrapMode="none" textAlign="right">
        {props.percent}
      </text>
    </box>
  );
}

function ProviderBlock(props: { quota: ProviderQuota; current: boolean; palette: Palette }) {
  const quota = () => props.quota;
  const windows = () => quota().windows.filter((window) => remainingPercent(window) !== null);
  // Failed, or the API reported nothing usable: both read as "0%?" — the reason is not shown.
  const unknown = () => quota().error !== null || (windows().length === 0 && quota().balance === null);
  const glyph = () => (quota().error !== null ? "!" : unknown() ? "·" : props.current ? "▸" : "•");
  return (
    <box flexDirection="column">
      <box flexDirection="row" gap={1}>
        <text fg={props.palette.muted} width={1} flexShrink={0} wrapMode="none">
          {glyph()}
        </text>
        <text fg={props.palette.text} flexShrink={1} minWidth={0} wrapMode="none" truncate>
          {quota().label}
        </text>
        <Show when={quota().plan}>
          {(plan) => (
            <text fg={props.palette.muted} flexShrink={2} minWidth={0} wrapMode="none" truncate>
              · {plan()}
            </text>
          )}
        </Show>
      </box>
      <For each={windows()}>
        {(window) => {
          const remaining = remainingPercent(window) ?? 0;
          return (
            <QuotaRow
              label={WINDOW_LABELS[window.kind]}
              cells={barCells(remaining, BAR_WIDTH)}
              percent={formatPercent(remaining)}
              palette={props.palette}
            />
          );
        }}
      </For>
      <Show when={quota().balance}>
        {(balance) => (
          <box flexDirection="row" paddingLeft={ROW_INDENT}>
            <text fg={props.palette.muted} width={LABEL_WIDTH} flexShrink={0} wrapMode="none">
              {BALANCE_LABEL}
            </text>
            <text fg={props.palette.text} wrapMode="none">
              {formatMoney(balance())}
            </text>
          </box>
        )}
      </Show>
      <Show when={unknown()}>
        <QuotaRow label={UNKNOWN_LABEL} cells={UNKNOWN_CELLS} percent={UNKNOWN_PERCENT} palette={props.palette} />
      </Show>
    </box>
  );
}
