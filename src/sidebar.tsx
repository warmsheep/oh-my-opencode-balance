/**
 * The sidebar block: a header row that toggles between the providers that are not hidden and
 * every provider, with a refresh button at its right edge, above one compact block per listed
 * provider; a provider's show/hide mark sits between its status glyph and its name. The block
 * sits in the session sidebar next to the other plugins' blocks — plain single-row text, no
 * frame of its own — and is therefore on screen for as long as the sidebar is.
 *
 * Only neutral grays are used: the default text color, the theme's muted gray, and a lighter
 * gray derived from it for the spent part of a bar. Provider rows are told apart by glyphs
 * (• normal, · no data, ! failed) and by `0%?`, never by color; the provider in use is the
 * first one until the user drags the blocks into an order of their own. Providers that cannot
 * be queried are not listed, and failure reasons are never shown.
 */
import type { ResolvedTheme } from "@opencode/theme/tui";
import { MouseButton, RGBA, type MouseEvent } from "@opentui/core";
import { For, Index, Show, createMemo, onCleanup } from "solid-js";

import type { CurrentModel } from "./current";
import {
  BALANCE_LABEL,
  BAR_BLOCK,
  HIDE_MARK,
  SHOW_MARK,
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

/**
 * A button inside a draggable block: the press stops at the button, so it is no drag handle,
 * and only a release on the very cell that was pressed activates it.
 */
const pressButton = (action: () => void) => {
  let pressed: { x: number; y: number } | null = null;
  return {
    onMouseDown: (event: MouseEvent) => {
      event.stopPropagation();
      pressed = { x: event.x, y: event.y };
    },
    onMouseUp: (event: MouseEvent) => {
      const at = pressed;
      pressed = null;
      if (at !== null && event.button === MouseButton.LEFT && event.x === at.x && event.y === at.y) {
        action();
      }
    },
  };
};

/** `shown` in its new order, laid over `all`: the rows that are not on screen keep their places. */
const over = (all: readonly string[], shown: readonly string[]): string[] => {
  let next = 0;
  return all.map((id) => (shown.includes(id) ? shown[next++] : id));
};

export function QuotaSidebar(props: {
  store: BalanceStore;
  current: () => CurrentModel | undefined;
  theme: () => ResolvedTheme;
  /** True lists every provider; false only those that are not hidden. */
  expanded: () => boolean;
  toggle: () => void;
  /** Row ids that are hidden: not listed while the block is collapsed. Empty or missing hides nothing. */
  hidden: () => readonly string[] | undefined;
  /** Hides a provider, or shows it again. */
  toggleHidden: (id: string) => void;
  /** Row ids in the order the user dragged them into; empty or missing means the default order. */
  order: () => readonly string[] | undefined;
  /** Keeps the order a drag left behind. */
  reorder: (ids: readonly string[]) => void;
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
  const isHidden = (row: ProviderQuota): boolean => (props.hidden() ?? []).includes(row.id);
  const allRows = createMemo(() => orderRows(store.rows(), currentProviderID(), props.order()));
  // Expanded lists every provider; collapsed only those not hidden.
  const visibleRows = createMemo(() => {
    const all = allRows();
    return props.expanded() ? all : all.filter((row) => !isHidden(row));
  });

  /**
   * The drag under way: the pressed block's position among the blocks on screen, the on-screen
   * row ids in the order the drag is turning them into, every row id (hidden ones included, so
   * a saved order keeps them in place), and the bottom edge of each on-screen block as laid out
   * at the press. The cursor is mapped against that layout — the one the user saw when they
   * pressed — because the preview it drives keeps moving blocks under the cursor.
   */
  let drag: { index: number; all: string[]; shown: string[]; bottoms: number[] } | null = null;
  const startDrag = (event: MouseEvent) => {
    const block = event.currentTarget;
    if (event.button !== MouseButton.LEFT || block === null) {
      return;
    }
    const siblings = block.parent?.getChildrenSortedByPrimaryAxis() ?? [];
    const index = siblings.indexOf(block);
    if (index === -1) {
      return;
    }
    drag = {
      index,
      all: allRows().map((row) => row.id),
      shown: visibleRows().map((row) => row.id),
      bottoms: siblings.map((sibling) => sibling.screenY + sibling.height),
    };
  };
  const dragTo = (event: MouseEvent) => {
    if (drag === null) {
      return;
    }
    // The block under the cursor is the first whose bottom edge is below it; past the last one, the last.
    const hit = drag.bottoms.findIndex((bottom) => event.y < bottom);
    const index = hit === -1 ? drag.bottoms.length - 1 : hit;
    if (index === drag.index) {
      return;
    }
    const [id] = drag.shown.splice(drag.index, 1);
    drag.shown.splice(index, 0, id);
    drag.index = index;
    props.reorder(over(drag.all, drag.shown));
  };
  const endDrag = () => {
    drag = null;
  };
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
            OMO-balance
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
      {/* The blocks' own column: its children are exactly the blocks, in display order. */}
      <box flexDirection="column" onMouseDrag={dragTo} onMouseUp={endDrag} onMouseDragEnd={endDrag}>
        {/* A place, not a provider, owns its block: a drag changes what a place shows, it moves no node. */}
        <Index each={visibleRows()}>
          {(quota) => (
            <ProviderBlock
              quota={quota}
              hidden={() => isHidden(quota())}
              palette={palette()}
              onMouseDown={startDrag}
              toggleHidden={() => props.toggleHidden(quota().id)}
            />
          )}
        </Index>
      </box>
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

function ProviderBlock(props: {
  /** The provider this block's place shows right now. */
  quota: () => ProviderQuota;
  /** True while the provider is hidden. */
  hidden: () => boolean;
  palette: Palette;
  /** A press anywhere else in the block may turn into a drag of the block. */
  onMouseDown: (event: MouseEvent) => void;
  toggleHidden: () => void;
}) {
  const quota = props.quota;
  const toggle = pressButton(props.toggleHidden);
  const windows = () => quota().windows.filter((window) => remainingPercent(window) !== null);
  // Failed, or the API reported nothing usable: both read as "0%?" — the reason is not shown.
  const unknown = () => quota().error !== null || (windows().length === 0 && quota().balance === null);
  const glyph = () => (quota().error !== null ? "!" : unknown() ? "·" : "•");
  return (
    <box flexDirection="column" onMouseDown={props.onMouseDown}>
      <box flexDirection="row" gap={1}>
        <text fg={props.palette.muted} width={1} flexShrink={0} wrapMode="none">
          {glyph()}
        </text>
        {/* After the status glyph, before the name: `-` while listed, `+` while hidden. */}
        <text
          fg={props.palette.muted}
          width={1}
          flexShrink={0}
          wrapMode="none"
          onMouseDown={toggle.onMouseDown}
          onMouseUp={toggle.onMouseUp}
        >
          {props.hidden() ? SHOW_MARK : HIDE_MARK}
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
