/**
 * The right-side panel: header (title, updated time, current provider), one card per
 * connected provider, key hints. Everything is driven by the store's signals plus the
 * slot's reactive `width`, so it re-lays out when the pane is resized or goes full-screen.
 */
import type { Context, PanelInput } from "@opencode/plugin/tui/context";
import type { ResolvedTheme } from "@opencode/theme/tui";
import { RGBA, TextAttributes, type ScrollBoxOptions } from "@opentui/core";
import { For, Show, createMemo, onCleanup } from "solid-js";

import type { CurrentModel } from "./current";
import {
  BALANCE_LABEL,
  BAR_EMPTY,
  BAR_FILLED,
  WINDOW_LABELS,
  balanceLevel,
  barCells,
  displayWidth,
  formatClock,
  formatMoney,
  formatPercent,
  formatReset,
  orderRows,
  remainingLevel,
  type Level,
} from "./quota/display";
import { remainingPercent } from "./quota/derive";
import type { Balance, ProviderQuota, QuotaWindow } from "./quota/types";
import type { BalanceStore } from "./store";

/** The panel refreshes itself this often while it is open; closing it stops the timer. */
const REFRESH_INTERVAL_MS = 60_000;
/** From this pane width on, each window row also shows its reset time beside the bar. */
const WIDE_WIDTH = 56;
const BAR_MIN_WIDTH = 5;
const LABEL_WIDTH = 4;
/** "~100%": the stale mark plus a three-digit percentage. */
const PERCENT_WIDTH = 5;
/** Columns a row spends outside the bar: label, percent text and the gaps between them. */
const ROW_CHROME = LABEL_WIDTH + PERCENT_WIDTH + 2;
/** …plus, in wide mode, room for the reset caption (at most 15 columns: "5天10小时后重置") and its gap. */
const WIDE_EXTRA = 16;
/** Columns the pane spends outside a row: card border and padding, list padding, scrollbar. */
const CARD_CHROME = 7;

/** The few theme tokens the panel reads, resolved once per theme change. */
export interface Palette {
  text: RGBA;
  muted: RGBA;
  faint: RGBA;
  accent: RGBA;
  border: RGBA;
  track: RGBA;
  scrollbar: RGBA;
  /** Background the host paints behind the panel in side-panel presentation. */
  surface: RGBA;
  /** …and in full-screen presentation. */
  surfaceFullscreen: RGBA;
  success: RGBA;
  warning: RGBA;
  error: RGBA;
}

export function paletteOf(theme: ResolvedTheme): Palette {
  return {
    text: theme.text.base,
    muted: theme.text.muted,
    faint: theme.text.faint,
    accent: theme.text.action.primary.base,
    border: theme.border.base,
    track: theme.background.raised.high,
    scrollbar: theme.scrollbar.base,
    surface: theme.background.raised.base,
    surfaceFullscreen: theme.background.base,
    success: theme.text.feedback.success.base,
    warning: theme.text.feedback.warning.base,
    error: theme.text.feedback.error.base,
  };
}

const levelColor = (palette: Palette, level: Level): RGBA => palette[level];

/** A one-row horizontal divider — the host's own idiom for a rule (a box with only a top border). */
function Rule(props: { color: RGBA }) {
  return <box flexShrink={0} border={["top"]} borderColor={props.color} />;
}

export function BalancePanel(props: {
  panel: PanelInput;
  store: BalanceStore;
  current: () => CurrentModel | undefined;
  theme: () => ResolvedTheme;
  keymap: Context["keymap"];
  /** Subscribe to server announcements about connected providers; returns the unsubscribe function. */
  watch: (handler: () => void) => () => void;
}) {
  const timer = setInterval(() => void props.store.refresh(), REFRESH_INTERVAL_MS);
  onCleanup(() => clearInterval(timer));
  // A location that was still booting reports an empty catalog at first; re-read as soon as
  // the server announces the real one (or a newly connected credential).
  onCleanup(props.watch(() => void props.store.refresh()));
  void props.store.refresh();

  // Inline keys, active only while the panel owns input: the layer is disposed with this
  // component. Dialogs handle their own keys first, so these never fire under one.
  props.keymap.layer(() => ({
    commands: [
      { bind: "r", title: "刷新额度", run: () => void props.store.refresh() },
      { bind: "f", title: "切换全屏", run: () => props.panel.toggleFullscreen() },
      { bind: "escape", title: "关闭面板", run: () => props.panel.close() },
    ],
  }));

  const palette = createMemo(() => paletteOf(props.theme()));
  const currentProviderID = () => props.current()?.providerID;
  const isCurrent = (row: ProviderQuota): boolean => {
    const id = currentProviderID();
    return id !== undefined && row.providerIDs.includes(id);
  };
  const rows = createMemo(() => orderRows(props.store.rows(), currentProviderID()));
  // Reset times are relative to the last completed round, so they advance with every refresh.
  const now = () => props.store.updatedAt() ?? Date.now();
  const caption = () => {
    const updatedAt = props.store.updatedAt();
    if (updatedAt === null) {
      return props.store.loading() ? "查询中…" : "";
    }
    const clock = `${formatClock(updatedAt)} 更新`;
    return props.store.loading() ? `${clock} · 刷新中` : clock;
  };
  const noProviders = () =>
    props.store.updatedAt() !== null &&
    !props.store.loading() &&
    props.store.rows().length === 0 &&
    props.store.unsupported().length === 0 &&
    props.store.readError() === null;
  // The host paints a raised surface behind a side panel and the base one behind a full-screen
  // panel; the scrollbar track must follow both that and theme changes.
  const scrollbar = createMemo((): NonNullable<ScrollBoxOptions["verticalScrollbarOptions"]> => ({
    position: "absolute",
    right: 0,
    top: 0,
    width: 1,
    height: "100%",
    trackOptions: {
      backgroundColor: props.panel.presentation === "panel" ? palette().surface : palette().surfaceFullscreen,
      foregroundColor: palette().scrollbar,
    },
  }));

  return (
    <box flexDirection="column" height="100%" minHeight={0}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
        <box flexDirection="row" justifyContent="space-between">
          <text fg={palette().text} attributes={TextAttributes.BOLD} flexShrink={0}>
            额度与余额
          </text>
          <text fg={palette().faint} wrapMode="none">
            {caption()}
          </text>
        </box>
        <Show when={props.current()} fallback={<text fg={palette().faint} wrapMode="none">尚未选择模型</text>}>
          {(model) => (
            <box flexDirection="row" gap={1}>
              <text fg={palette().muted} flexShrink={0}>
                当前
              </text>
              <text fg={palette().accent} attributes={TextAttributes.BOLD} flexShrink={1} minWidth={0} wrapMode="none" truncate>
                {model().providerName}
              </text>
              {/* In a narrow pane one clean provider name beats two truncated ones. */}
              <Show when={props.panel.width >= WIDE_WIDTH}>
                <text fg={palette().muted} flexShrink={1} minWidth={0} wrapMode="none" truncate>
                  · {model().modelName}
                </text>
              </Show>
            </box>
          )}
        </Show>
      </box>
      <Rule color={palette().border} />
      <scrollbox
        flexGrow={1}
        minHeight={0}
        horizontalScrollbarOptions={{ visible: false }}
        verticalScrollbarOptions={scrollbar()}
      >
        <box flexDirection="column" gap={1} paddingLeft={1} paddingRight={1} paddingTop={1} paddingBottom={1}>
          <Show when={props.store.readError()}>
            {(message) => (
              <text fg={palette().error} wrapMode="char">
                读取已连接供应商失败：{message()}
              </text>
            )}
          </Show>
          <Show when={noProviders()}>
            <text fg={palette().muted}>未检测到已连接的供应商</text>
            <text fg={palette().faint}>使用 /connect 连接供应商后按 r 刷新</text>
          </Show>
          <For each={rows()}>
            {(quota) => (
              <ProviderCard
                quota={quota}
                current={isCurrent(quota)}
                palette={palette()}
                width={() => props.panel.width}
                now={now}
              />
            )}
          </For>
          <Show when={props.store.unsupported().length > 0}>
            <text fg={palette().faint} wrapMode="char">
              暂不支持额度查询：{props.store.unsupported().join("、")}
            </text>
          </Show>
        </box>
      </scrollbox>
      <Rule color={palette().border} />
      <box flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={palette().faint} wrapMode="none">
          r 刷新 · f 全屏 · esc 关闭
        </text>
      </box>
    </box>
  );
}

function ProviderCard(props: {
  quota: ProviderQuota;
  current: boolean;
  palette: Palette;
  width: () => number;
  now: () => number;
}) {
  const quota = () => props.quota;
  const windows = () => quota().windows.filter((window) => remainingPercent(window) !== null);
  const bare = () => windows().length === 0 && quota().balance === null;
  const color = () => (props.current ? props.palette.accent : props.palette.border);
  const titleColor = () => (props.current ? props.palette.accent : props.palette.text);
  // The most informative title that fits on the border — the renderer drops one that does
  // not fit. The plan goes first, then the "current" marker (the accent border still carries
  // it); a label that fits nowhere is drawn inside the card instead.
  const title = createMemo(() => {
    const current = props.current ? "当前" : null;
    const candidates = [
      [current, quota().label, quota().plan],
      [current, quota().label],
      [quota().label],
    ];
    const room = props.width() - CARD_CHROME - 4;
    for (const parts of candidates) {
      const text = parts.filter((part): part is string => part !== null).join(" · ");
      if (displayWidth(text) <= room) {
        return { text, inside: false };
      }
    }
    return { text: quota().label, inside: true };
  });
  return (
    <box
      flexDirection="column"
      border
      borderColor={color()}
      title={title().inside ? undefined : title().text}
      titleColor={titleColor()}
      paddingLeft={1}
      paddingRight={1}
    >
      <Show when={title().inside}>
        <text fg={titleColor()} attributes={TextAttributes.BOLD} wrapMode="char">
          {title().text}
        </text>
      </Show>
      <For each={windows()}>
        {(window) => (
          <WindowRow window={window} stale={quota().stale} palette={props.palette} width={props.width} now={props.now} />
        )}
      </For>
      <Show when={quota().balance}>
        {(balance) => <BalanceRow balance={balance} stale={quota().stale} palette={props.palette} />}
      </Show>
      <Show when={bare() && quota().error === null}>
        <text fg={props.palette.faint}>暂无额度数据</text>
      </Show>
      <Show when={quota().error}>
        {(error) => (
          <text fg={props.palette.error} wrapMode="char">
            查询失败：{error()}
            {quota().stale ? "（以上为上次成功的数据）" : ""}
          </text>
        )}
      </Show>
    </box>
  );
}

function WindowRow(props: {
  window: QuotaWindow;
  stale: boolean;
  palette: Palette;
  width: () => number;
  now: () => number;
}) {
  const window = () => props.window;
  const remaining = () => remainingPercent(window()) ?? 0;
  const color = () => levelColor(props.palette, remainingLevel(remaining()));
  const wide = () => props.width() >= WIDE_WIDTH;
  const cells = () =>
    barCells(
      remaining(),
      Math.max(BAR_MIN_WIDTH, props.width() - CARD_CHROME - ROW_CHROME - (wide() ? WIDE_EXTRA : 0)),
    );
  const reset = () => formatReset(window().resetAt, props.now());
  return (
    <box flexDirection="column">
      <box flexDirection="row" gap={1}>
        <text fg={props.palette.muted} width={LABEL_WIDTH} flexShrink={0} wrapMode="none">
          {WINDOW_LABELS[window().kind]}
        </text>
        {/* The bar takes every column the row has left and never shrinks or wraps: when a
            row is too tight, the reset caption is what gives way, so bar edges stay aligned. */}
        <text flexShrink={0} wrapMode="none">
          <span style={{ fg: color() }}>{BAR_FILLED.repeat(cells().filled)}</span>
          <span style={{ fg: props.palette.track }}>{BAR_EMPTY.repeat(cells().empty)}</span>
        </text>
        {/* Always present in wide mode — even without a reset time — so the percent column stays put. */}
        <Show when={wide()}>
          <text fg={props.palette.faint} flexGrow={1} minWidth={0} truncate textAlign="right">
            {reset()}
          </text>
        </Show>
        <text fg={color()} width={PERCENT_WIDTH} flexShrink={0} wrapMode="none" textAlign="right">
          {formatPercent(remaining(), props.stale)}
        </text>
      </box>
      <Show when={!wide() && reset() !== ""}>
        <text fg={props.palette.faint} paddingLeft={LABEL_WIDTH + 1} wrapMode="none">
          {reset()}
        </text>
      </Show>
    </box>
  );
}

function BalanceRow(props: { balance: () => Balance; stale: boolean; palette: Palette }) {
  const color = () => levelColor(props.palette, balanceLevel(props.balance().total));
  return (
    <box flexDirection="row" gap={1}>
      <text fg={props.palette.muted} width={LABEL_WIDTH} flexShrink={0} wrapMode="none">
        {BALANCE_LABEL}
      </text>
      <text fg={color()} attributes={TextAttributes.BOLD}>
        {`${props.stale ? "~" : ""}${formatMoney(props.balance())}`}
      </text>
    </box>
  );
}
