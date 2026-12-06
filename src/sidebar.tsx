/**
 * The sidebar block: a header row that toggles between the current provider and every
 * provider, with a refresh button at its right edge, above one compact block per provider.
 * It sits in the session sidebar next to the other plugins' blocks — same single-row text,
 * same bordered box — and is therefore on screen for as long as the sidebar is.
 *
 * Only the theme's two neutral text colors are used: the default text color and its muted
 * gray. State is told apart by glyphs (▸ current, • normal, · no data, ! failed) and the
 * stale mark `~`, never by color.
 */
import type { ResolvedTheme } from "@opencode/theme/tui";
import { MouseButton, RGBA, type MouseEvent } from "@opentui/core";
import { For, Show, createMemo, onCleanup } from "solid-js";

import type { CurrentModel } from "./current";
import {
  BALANCE_LABEL,
  BAR_EMPTY,
  BAR_FILLED,
  WINDOW_LABELS,
  barCells,
  clip,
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
/** "5h", "7d", "30d" and "余额" (two double-width glyphs) followed by one space. */
const LABEL_WIDTH = 5;
/**
 * The session sidebar is 42 columns wide. After its 4 columns of padding, the slot's 1,
 * this block's border (2) and padding (2), 33 remain; a row spends 13 on indent and label
 * and 6 on the percent, which leaves 20 for the bar — so a row fills the block exactly.
 */
const BAR_WIDTH = 20;
/** "~100%" right-aligned behind one space. Indent + label + bar + percent = 33 columns. */
const PERCENT_WIDTH = 33 - ROW_INDENT - LABEL_WIDTH - BAR_WIDTH;

/** The only colors the block uses: the theme's default text, its muted gray, and the gray border. */
export interface Palette {
  text: RGBA;
  muted: RGBA;
  border: RGBA;
}

export function paletteOf(theme: ResolvedTheme): Palette {
  return { text: theme.text.base, muted: theme.text.muted, border: theme.border.base };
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
  const currentUnsupported = () =>
    !props.expanded() && currentProviderID() !== undefined && !allRows().some((row) => speaksFor(row, currentProviderID()));

  return (
    <box
      flexDirection="column"
      border
      borderColor={palette().border}
      paddingTop={1}
      paddingBottom={1}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center">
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
      <Show when={store.readError()}>
        {(message) => (
          <text fg={palette().muted} paddingLeft={ROW_INDENT} wrapMode="char">
            读取失败：{message()}
          </text>
        )}
      </Show>
      <Show when={nothingConnected()}>
        <text fg={palette().muted} paddingLeft={ROW_INDENT}>
          未检测到已连接的供应商
        </text>
      </Show>
      <For each={visibleRows()}>
        {(quota) => <ProviderBlock quota={quota} current={speaksFor(quota, currentProviderID())} palette={palette()} />}
      </For>
      <Show when={currentUnsupported()}>
        <text fg={palette().muted} paddingLeft={ROW_INDENT}>
          当前供应商暂不支持额度查询
        </text>
      </Show>
      <Show when={props.expanded() && store.unsupported().length > 0}>
        <text fg={palette().muted} paddingLeft={ROW_INDENT} wrapMode="char">
          暂不支持：{store.unsupported().join("、")}
        </text>
      </Show>
    </box>
  );
}

function ProviderBlock(props: { quota: ProviderQuota; current: boolean; palette: Palette }) {
  const quota = () => props.quota;
  const windows = () => quota().windows.filter((window) => remainingPercent(window) !== null);
  const bare = () => windows().length === 0 && quota().balance === null;
  const glyph = () => (quota().error !== null ? "!" : bare() ? "·" : props.current ? "▸" : "•");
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
          const remaining = () => remainingPercent(window) ?? 0;
          const cells = () => barCells(remaining(), BAR_WIDTH);
          return (
            <box flexDirection="row" paddingLeft={ROW_INDENT}>
              <text fg={props.palette.muted} width={LABEL_WIDTH} flexShrink={0} wrapMode="none">
                {WINDOW_LABELS[window.kind]}
              </text>
              {/* One text with two colored spans: an empty stand-alone text still occupies a column. */}
              <text flexShrink={0} wrapMode="none">
                <span style={{ fg: props.palette.text }}>{BAR_FILLED.repeat(cells().filled)}</span>
                <span style={{ fg: props.palette.muted }}>{BAR_EMPTY.repeat(cells().empty)}</span>
              </text>
              <text fg={props.palette.text} width={PERCENT_WIDTH} flexShrink={0} wrapMode="none" textAlign="right">
                {formatPercent(remaining(), quota().stale)}
              </text>
            </box>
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
              {`${quota().stale ? "~" : ""}${formatMoney(balance())}`}
            </text>
          </box>
        )}
      </Show>
      <Show when={bare() && quota().error === null}>
        <text fg={props.palette.muted} paddingLeft={ROW_INDENT + LABEL_WIDTH} wrapMode="none">
          暂无额度数据
        </text>
      </Show>
      {/* The "!" on the provider row already says "failed": show the message itself, as a
          continuation line under the name, cut at the end so a status code at its start survives. */}
      <Show when={quota().error}>
        {(error) => (
          <box flexDirection="row" paddingLeft={ROW_INDENT}>
            <text fg={props.palette.text} wrapMode="none">
              {clip(error(), 33 - ROW_INDENT)}
            </text>
          </box>
        )}
      </Show>
    </box>
  );
}
