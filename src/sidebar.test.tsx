import type { ResolvedTheme } from "@opencode/theme/tui";
import { RGBA } from "@opentui/core";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createSignal } from "solid-js";

import type { CurrentModel } from "./current";
import { SHOW_MARK, HIDE_MARK, displayWidth } from "./quota/display";
import type { ResolveInput } from "./quota/resolve";
import type { ProviderQuota, QuotaWindow } from "./quota/types";
import { QuotaSidebar, lighten, paletteOf } from "./sidebar";
import { createBalanceStore } from "./store";

type Setup = Awaited<ReturnType<typeof testRender>>;
type Button = typeof MouseButtons.LEFT | typeof MouseButtons.RIGHT;

/** The block owns 37 columns of the 42-column sidebar; with the sidebar's padding a row ends at column 39. */
const BLOCK_WIDTH = 37;
const ROW_END = 39;

const setups: Setup[] = [];
afterEach(async () => {
  for (const setup of setups.splice(0)) {
    await setup.dispose();
  }
});

const color = (r: number, g: number, b: number) => RGBA.fromInts(r, g, b, 255);

/** Only the tokens `paletteOf` reads; colors are deliberately distinct to tell spans apart. */
function themeOf(text: RGBA, muted: RGBA, background: RGBA): ResolvedTheme {
  return { text: { base: text, muted }, background: { raised: { base: background } } } as unknown as ResolvedTheme;
}

const base = color(255, 255, 255);
const muted = color(170, 170, 170);
const surface = color(20, 20, 20);
const fakeTheme = themeOf(base, muted, surface);
const otherTheme = themeOf(color(255, 128, 0), color(200, 130, 60), color(40, 40, 40));
const TITLE = "OMO-balance";
/** The spent part of a bar: the theme's gray halfway to the sidebar background. */
const track = lighten(muted, surface);

const window = (kind: QuotaWindow["kind"], remainingPercent: number): QuotaWindow => ({
  kind,
  usedPercent: 100 - remainingPercent,
  remainingPercent,
  used: null,
  limit: null,
  remaining: null,
  resetAt: null,
});

const row = (fields: Partial<ProviderQuota> & Pick<ProviderQuota, "id">): ProviderQuota => ({
  label: fields.id.toUpperCase(),
  providerIDs: [fields.id],
  plan: null,
  windows: [],
  balance: null,
  error: null,
  ...fields,
});

const glm: CurrentModel = {
  providerID: "zhipuai-coding-plan",
  providerName: "Zhipu AI Coding Plan",
  modelID: "glm-5.4",
  modelName: "GLM-5.4",
};
const glmCard = (): ProviderQuota =>
  row({
    id: "glm",
    label: "Zhipu AI Coding Plan",
    providerIDs: ["zhipuai-coding-plan"],
    plan: "pro",
    windows: [window("5h", 62.5), window("weekly", 83.1)],
  });
const kimiCard = (): ProviderQuota =>
  row({ id: "kimi", label: "Kimi For Coding (kimi.com)", providerIDs: ["kimi-code-plan-cn"], windows: [window("5h", 100)] });
const mimoCard = (): ProviderQuota =>
  row({ id: "mimo", label: "Xiaomi Token Plan (China)", error: "接口返回 HTTP 401（Cookie 可能已过期）" });
const deepseekCard = (): ProviderQuota => row({ id: "deepseek", label: "DeepSeek", balance: { total: 110, currency: "CNY" } });
const allCards = (): ProviderQuota[] => [kimiCard(), glmCard(), mimoCard(), deepseekCard()];

const nothing = async (): Promise<ResolveInput> => ({ providers: [], integrations: [], credentials: [], mimoCookie: null });
const NOW = 1_700_000_000_000;

const BAR_WIDTH = 24;
/**
 * A quota row exactly as captured, trailing padding removed: indent, label, bar, percent.
 * Both parts of the bar are the same block glyph — they differ by gray, which a text frame
 * cannot show — so `remaining` only decides the percent text here.
 */
const quotaRow = (label: string, remaining: number, percent = `${Math.floor(remaining)}%`): string => {
  // Labels are padded to five display columns ("额度" is one glyph pair of four).
  const padded = label + " ".repeat(5 - displayWidth(label));
  return `  ${"  "}${padded}${"▆".repeat(BAR_WIDTH)}${percent.padStart(6)}`;
};
const unknownRow = quotaRow("额度", 0, "0%?");
const headerRowText = (arrow: string): string => `  ${arrow} ${TITLE}${" ".repeat(BLOCK_WIDTH - 2 - TITLE.length - 1)}↻`;
/** The column of the show/hide mark: after the sidebar's padding, the status glyph and the gap. */
const MARK_COLUMN = 4;
/** A provider's name row as captured: the status glyph, the mark, then the name. */
const nameRow = (mark: string, row: string): string => `  ${row[0]} ${mark} ${row.slice(2)}`;

/** Each provider's id by the name its block shows. */
const LABELS: Record<string, string> = {
  kimi: "Kimi For Coding",
  mimo: "Xiaomi Token Plan",
  glm: "Zhipu AI Coding Plan",
  deepseek: "DeepSeek",
};
/** The ids of the providers a frame lists, top to bottom; the ones it does not list are left out. */
const listedIn = (frame: string): string[] =>
  Object.entries(LABELS)
    .map(([id, label]) => [frame.indexOf(label), id] as const)
    .filter(([index]) => index !== -1)
    .sort((a, b) => a[0] - b[0])
    .map(([, id]) => id);

async function mount(input: {
  rows: ProviderQuota[];
  read?: () => Promise<ResolveInput>;
  current?: CurrentModel;
  expanded?: boolean;
  /** The order an earlier drag saved. */
  order?: string[];
  /** The providers an earlier click hid. */
  hidden?: string[];
}) {
  const [expanded, setExpanded] = createSignal(input.expanded ?? false);
  const [order, setOrder] = createSignal<string[] | undefined>(input.order);
  const [hidden, setHidden] = createSignal<string[] | undefined>(input.hidden);
  let toggles = 0;
  // Every order a drag reported, and every show/hide button clicked, in sequence.
  const reorders: string[][] = [];
  const marks: string[] = [];
  const watchers: Array<() => void> = [];
  const store = createBalanceStore({
    read: input.read ?? nothing,
    fetchQuota: async () => input.rows,
    now: () => NOW,
  });
  const [theme, setTheme] = createSignal(fakeTheme);
  const setup = await testRender(
    () => (
      // The host's session sidebar: 42 columns, 2 columns of horizontal padding, then the
      // slot's own column (gap 1, paddingRight 1).
      <box width={42} paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexDirection="column" flexShrink={0} gap={1} paddingRight={1}>
          <QuotaSidebar
            store={store}
            current={() => input.current}
            theme={theme}
            expanded={expanded}
            toggle={() => {
              toggles += 1;
              setExpanded(!expanded());
            }}
            order={order}
            reorder={(next) => {
              reorders.push([...next]);
              setOrder([...next]);
            }}
            hidden={hidden}
            toggleHidden={(id) => {
              marks.push(id);
              setHidden((ids) => (ids?.includes(id) ? ids.filter((row) => row !== id) : [...(ids ?? []), id]));
            }}
            watch={(handler) => {
              watchers.push(handler);
              return () => void watchers.splice(watchers.indexOf(handler), 1);
            }}
          />
        </box>
      </box>
    ),
    { width: 42, height: 30 },
  );
  setups.push(setup);
  // A round that cannot even read the connected providers never sets updatedAt.
  await setup.waitFor(() => store.updatedAt() !== null || store.readError() !== null);
  await setup.renderOnce();
  const lines = () => setup.captureCharFrame().split("\n").map((line) => line.trimEnd());
  const headerRow = () => lines().find((line) => line.includes(TITLE)) ?? "";
  // A captured frame holds one JS character per cell, but a CJK glyph still covers two
  // columns: every position below is a display column, never a JS index.
  const column = (line: string, part: string): number => displayWidth(line.slice(0, line.indexOf(part)));
  const click = async (part: string, button: Button = MouseButtons.LEFT) => {
    const header = headerRow();
    await setup.mockMouse.click(column(header, part), lines().indexOf(header), button);
    await setup.renderOnce();
  };
  // The screen row of a provider's name line: where a drag of its block presses.
  const rowOf = (label: string): number => lines().findIndex((line) => line.includes(label));
  return {
    setup,
    store,
    watchers,
    reorders,
    marks,
    toggles: () => toggles,
    frame: () => setup.captureCharFrame(),
    /** The provider ids in the order the frame lists them. */
    listed: () => listedIn(setup.captureCharFrame()),
    lines,
    headerRow,
    column,
    click,
    rowOf,
    /** Click the `-` / `+` at the right edge of a provider's name. */
    clickMark: async (label: string, button: Button = MouseButtons.LEFT) => {
      await setup.mockMouse.click(MARK_COLUMN, rowOf(label), button);
      await setup.renderOnce();
    },
    /** Press on the `from` block's name and drag to the `to` block's name, as a user reorders. */
    drag: async (from: string, to: string, button: Button = MouseButtons.LEFT) => {
      await setup.mockMouse.drag(10, rowOf(from), 10, rowOf(to), button);
      await setup.renderOnce();
    },
    switchTheme: async (next: ResolvedTheme) => {
      setTheme(next);
      await setup.renderOnce();
    },
  };
}

describe("QuotaSidebar header", () => {
  test("collapsed: the toggle arrow, the title and the refresh button on the block's last column, no frame", async () => {
    const { lines, headerRow, column } = await mount({ rows: [] });
    const header = headerRow();
    expect(header).toBe(headerRowText("▸"));
    expect(header).toBe("  ▸ OMO-balance                       ↻");
    expect(column(header, "▸")).toBe(2);
    expect(column(header, "↻")).toBe(ROW_END - 1);
    // Plain rows only: nothing is drawn around the block.
    expect(lines().join("\n")).not.toMatch(/[│┌┐└┘]/);
  });

  test("expanded: the arrow points down", async () => {
    const { headerRow } = await mount({ rows: [], expanded: true });
    expect(headerRow()).toBe(headerRowText("▾"));
  });

  test("re-reads every minute while mounted", async () => {
    const interval = spyOn(globalThis, "setInterval");
    await mount({ rows: [] });
    expect(interval).toHaveBeenCalledWith(expect.any(Function), 60_000);
    interval.mockRestore();
  });

  test("shows 刷新中 while a round is running, and clears it afterwards", async () => {
    let release = () => {};
    let slow = false;
    const { store, setup, headerRow } = await mount({
      rows: [],
      read: async () => {
        if (slow) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return nothing();
      },
    });
    slow = true;
    const round = store.refresh();
    await Promise.resolve();
    await setup.renderOnce();
    expect(store.loading()).toBe(true);
    expect(headerRow()).toContain("刷新中");

    release();
    await round;
    await setup.renderOnce();
    expect(headerRow()).not.toContain("刷新中");
  });
});

describe("QuotaSidebar interaction", () => {
  test("clicking the header expands to every provider, the hidden ones too, and collapses back", async () => {
    const { frame, click, toggles } = await mount({ rows: allCards(), current: glm, hidden: ["deepseek"] });
    expect(frame()).not.toContain("DeepSeek");

    await click("OMO-balance");
    expect(toggles()).toBe(1);
    const expanded = frame();
    expect(expanded).toContain("▾ OMO-balance");
    expect(expanded).toContain(nameRow(SHOW_MARK, "• DeepSeek"));
    expect(expanded.indexOf("Zhipu AI Coding Plan")).toBeLessThan(expanded.indexOf("Kimi For Coding"));

    await click("OMO-balance");
    expect(toggles()).toBe(2);
    expect(frame()).not.toContain("DeepSeek");
  });

  test("clicking the refresh button re-reads without toggling", async () => {
    let reads = 0;
    const { click, toggles } = await mount({ rows: [], read: async () => (reads += 1, nothing()) });
    await click("↻");
    expect(reads).toBe(2);
    expect(toggles()).toBe(0);
  });

  test("ignores clicks other than the primary button", async () => {
    const { click, toggles } = await mount({ rows: [] });
    await click("OMO-balance", MouseButtons.RIGHT);
    await click("↻", MouseButtons.RIGHT);
    expect(toggles()).toBe(0);
  });
});

describe("QuotaSidebar rows", () => {
  test("collapsed lists the providers that are not hidden: a block's rows adjacent, in their usual place", async () => {
    const { lines, frame, column } = await mount({ rows: allCards(), current: glm, hidden: ["mimo", "deepseek"] });
    const top = lines().findIndex((line) => line.includes(TITLE));
    expect(lines().slice(top, top + 6)).toEqual([
      headerRowText("▸"),
      // The provider in use is marked by its place, not by a different glyph.
      nameRow(HIDE_MARK, "• Zhipu AI Coding Plan · pro"),
      // 62.5% of 24 cells → 15 heavy; the percent is rounded down.
      quotaRow("5h", 62.5, "62%"),
      quotaRow("7d", 83.1, "83%"),
      nameRow(HIDE_MARK, "• Kimi For Coding (kimi.com)"),
      quotaRow("5h", 100),
    ]);
    // The mark follows the status glyph; the quota rows stay where they have always been.
    expect(column(lines()[top + 1], HIDE_MARK)).toBe(column(lines()[top], "▸") + 2);
    expect(column(lines()[top + 2], "5h")).toBe(4);
    for (const other of ["Xiaomi Token Plan", "DeepSeek"]) {
      expect(frame()).not.toContain(other);
    }
  });

  test("every full row spans exactly the block's 37 columns", async () => {
    const { lines } = await mount({ rows: [...allCards(), row({ id: "bare", label: "Bare" })], current: glm, expanded: true });
    const full = lines().filter((line) => /%/.test(line));
    expect(full.length).toBeGreaterThanOrEqual(5);
    for (const line of full) {
      expect(line.startsWith("    ")).toBe(true);
      expect(displayWidth(line)).toBe(ROW_END);
    }
  });

  test("expanded lists every provider with its glyph, balance and 0%? for what could not be read", async () => {
    const { frame, lines } = await mount({
      rows: [...allCards(), row({ id: "opencode", label: "OpenCode API" })],
      current: glm,
      expanded: true,
    });
    const text = frame();
    expect(text).toContain(nameRow(HIDE_MARK, "• Kimi For Coding (kimi.com)"));
    expect(text).toContain(quotaRow("5h", 100));
    // A failed request and a request without usable data both read "额度 ▆▆▆▆ 0%?".
    expect(text).toContain(nameRow(HIDE_MARK, "! Xiaomi Token Plan (China)"));
    expect(text).toContain(nameRow(HIDE_MARK, "· OpenCode API"));
    expect(lines().filter((line) => line === unknownRow)).toHaveLength(2);
    expect(unknownRow).toBe(`    额度 ${"▆".repeat(24)}   0%?`);
    // The reason is kept in the data but never shown.
    for (const secret of ["HTTP 401", "Cookie", "查询失败", "暂无额度数据"]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain(nameRow(HIDE_MARK, "• DeepSeek"));
    expect(text).toContain("余额 ¥110.00");
  });

  test("stacks the bars of one provider on adjacent rows", async () => {
    const { lines } = await mount({
      current: { providerID: "kimi-code-plan-cn", providerName: "Kimi", modelID: "kimi", modelName: "Kimi" },
      rows: [{ ...kimiCard(), windows: [window("5h", 100), window("weekly", 96), window("monthly", 98)] }],
    });
    const top = lines().findIndex((line) => line.includes("Kimi For Coding"));
    expect(lines().slice(top, top + 4)).toEqual([
      nameRow(HIDE_MARK, "• Kimi For Coding (kimi.com)"),
      quotaRow("5h", 100),
      quotaRow("7d", 96),
      quotaRow("30d", 98),
    ]);
  });

  test("keeps the percent column aligned, including 0% and 0%?", async () => {
    const { frame, lines } = await mount({
      current: glm,
      expanded: true,
      rows: [
        row({ id: "glm", label: "GLM", providerIDs: ["zhipuai-coding-plan"], windows: [window("5h", 62.5), window("weekly", 0.4), window("monthly", 100)] }),
        mimoCard(),
        deepseekCard(),
      ],
    });
    // 0.4% reads as "0%" but keeps a visible sliver of bar — unlike a quota that could not be read.
    expect(frame()).toContain(quotaRow("7d", 0.4, "0%"));
    expect(frame()).toContain(quotaRow("30d", 100));
    expect(frame()).toContain(unknownRow);
    // Every bar row ends on the same column, whatever its percent (the "?" of "0%?" included).
    const ends = lines().filter((line) => /▆/.test(line)).map((line) => displayWidth(line));
    expect(ends).toHaveLength(4);
    expect(new Set(ends)).toEqual(new Set([ROW_END]));
    expect(frame()).toContain("余额 ¥110.00");
  });

  test("keeps a long name on one row inside the block", async () => {
    const { frame, lines } = await mount({
      expanded: true,
      rows: [row({ id: "long", label: "A Very Long Provider Name That Cannot Fit The Sidebar Column At All", windows: [window("5h", 50)] })],
    });
    // The renderer cuts an over-long name in the middle, keeping head and tail.
    expect(frame()).toContain(nameRow(HIDE_MARK, "• A Very Long Pro...r Column At All"));
    for (const line of lines().filter((line) => line.trim() !== "")) {
      expect(displayWidth(line)).toBeLessThanOrEqual(ROW_END);
    }
  });

  test("explains an empty or unsupported state without error text", async () => {
    const empty = await mount({ rows: [] });
    expect(empty.frame()).toContain("未检测到已连接的供应商");

    // Not even the provider list could be read: one nameless "0%?" row, no reason.
    const unreadable = await mount({
      rows: [],
      read: async () => {
        throw new Error("offline");
      },
    });
    expect(unreadable.frame()).toContain(unknownRow);
    expect(unreadable.frame()).not.toContain("offline");
    expect(unreadable.frame()).not.toContain("读取失败");

    // The provider in use has no quota row: say so — and, every other provider hidden, say only that.
    const unsupported = await mount({
      rows: allCards(),
      current: { providerID: "openai", providerName: "OpenAI", modelID: "gpt", modelName: "GPT" },
      hidden: ["glm", "kimi", "mimo", "deepseek"],
    });
    expect(unsupported.frame()).toContain("当前供应商无额度信息");
    expect(unsupported.frame()).not.toContain("Zhipu AI Coding Plan");
  });

  test("never lists the providers it cannot query", async () => {
    const read = async (): Promise<ResolveInput> => ({
      providers: [{ id: "strata", name: "Strata (local)", activation: "enabled" }],
      integrations: [],
      credentials: [],
      mimoCookie: null,
    });
    const collapsed = await mount({ rows: [glmCard()], current: glm, read });
    expect(collapsed.frame()).not.toContain("Strata");
    const expanded = await mount({ rows: [glmCard()], current: glm, read, expanded: true });
    expect(expanded.frame()).not.toContain("Strata");
    expect(expanded.frame()).not.toContain("暂不支持");
    // …but a provider that is connected still keeps "nothing connected" from being claimed.
    const alone = await mount({ rows: [], read });
    expect(alone.frame()).not.toContain("未检测到已连接的供应商");
  });
});

describe("QuotaSidebar show/hide", () => {
  test("nothing is hidden until a `-` is clicked: collapsed lists every provider, one `-` each", async () => {
    const { listed, lines } = await mount({ rows: allCards(), current: glm });
    expect(listed()).toEqual(["glm", "kimi", "mimo", "deepseek"]);
    expect(lines().filter((line) => line.startsWith("  ") && line[4] === HIDE_MARK)).toHaveLength(4);
  });

  test("clicking `-` hides the provider while collapsed, and `+` shows it again; expanded keeps it listed", async () => {
    const { frame, click, clickMark, marks, listed } = await mount({ rows: allCards(), current: glm });
    await clickMark("DeepSeek");
    expect(marks).toEqual(["deepseek"]);
    expect(listed()).toEqual(["glm", "kimi", "mimo"]);

    // Expanded, the hidden provider is still listed, now with a `+`.
    await click("OMO-balance");
    expect(frame()).toContain(nameRow(SHOW_MARK, "• DeepSeek"));
    expect(frame()).toContain(nameRow(HIDE_MARK, "• Kimi For Coding (kimi.com)"));

    await clickMark("DeepSeek");
    expect(marks).toEqual(["deepseek", "deepseek"]);
    expect(frame()).toContain(nameRow(HIDE_MARK, "• DeepSeek"));
  });

  test("what was hidden earlier stays hidden across remounts", async () => {
    const hidden = ["kimi", "mimo", "deepseek"];
    const collapsed = await mount({ rows: allCards(), current: glm, hidden });
    expect(collapsed.listed()).toEqual(["glm"]);
    const expanded = await mount({ rows: allCards(), current: glm, hidden, expanded: true });
    expect(expanded.frame()).toContain(nameRow(SHOW_MARK, "! Xiaomi Token Plan (China)"));
  });

  test("the button is no drag handle, and only the primary button clicks it", async () => {
    const { setup, reorders, marks, clickMark, rowOf, listed } = await mount({ rows: allCards(), current: glm, expanded: true });
    // Pressed and dragged off, it neither drags the block nor counts as a click.
    await setup.mockMouse.drag(MARK_COLUMN, rowOf("Zhipu AI Coding Plan"), MARK_COLUMN, rowOf("DeepSeek"));
    await setup.renderOnce();
    expect(reorders).toEqual([]);
    expect(marks).toEqual([]);
    await clickMark("DeepSeek", MouseButtons.RIGHT);
    expect(marks).toEqual([]);
    expect(listed()).toEqual(["glm", "kimi", "mimo", "deepseek"]);
  });
});

describe("QuotaSidebar drag", () => {
  const DEFAULT = ["glm", "kimi", "mimo", "deepseek"];

  test("dragging a block onto another one moves it there, and saves the order", async () => {
    const { drag, listed, reorders } = await mount({ rows: allCards(), current: glm, expanded: true });
    expect(listed()).toEqual(DEFAULT);
    await drag("Zhipu AI Coding Plan", "Xiaomi Token Plan");
    expect(listed()).toEqual(["kimi", "mimo", "glm", "deepseek"]);
    expect(reorders.at(-1)).toEqual(["kimi", "mimo", "glm", "deepseek"]);
    // The next drag starts from the layout on screen: dragging it back restores the default.
    // Each boundary the cursor crosses is one saved order: two per drag here.
    await drag("Zhipu AI Coding Plan", "Kimi For Coding");
    expect(listed()).toEqual(DEFAULT);
    expect(reorders).toEqual([
      ["kimi", "glm", "mimo", "deepseek"],
      ["kimi", "mimo", "glm", "deepseek"],
      ["kimi", "glm", "mimo", "deepseek"],
      DEFAULT,
    ]);
  });

  test("a drop past the last block moves the block to the end; a release ends the drag", async () => {
    const { setup, drag, rowOf, listed, reorders } = await mount({ rows: allCards(), current: glm, expanded: true });
    await setup.mockMouse.drag(10, rowOf("Zhipu AI Coding Plan"), 10, rowOf("DeepSeek") + 1);
    await setup.renderOnce();
    expect(listed()).toEqual(["kimi", "mimo", "deepseek", "glm"]);
    expect(reorders).toHaveLength(3);
    // Movement after the release is no drag.
    await setup.mockMouse.moveTo(10, rowOf("Kimi For Coding"));
    await setup.renderOnce();
    expect(listed()).toEqual(["kimi", "mimo", "deepseek", "glm"]);
    expect(reorders).toHaveLength(3);
    // A new drag starts fresh from the layout on screen: the last block pulled onto the one above moves up.
    await drag("Zhipu AI Coding Plan", "DeepSeek");
    expect(listed()).toEqual(["kimi", "mimo", "glm", "deepseek"]);
    expect(reorders).toHaveLength(4);
  });

  test("a click on a block, or a drag with another button, leaves the order alone", async () => {
    const { setup, drag, rowOf, listed, reorders } = await mount({ rows: allCards(), current: glm, expanded: true });
    await setup.mockMouse.click(10, rowOf("Zhipu AI Coding Plan"));
    await drag("Zhipu AI Coding Plan", "DeepSeek", MouseButtons.RIGHT);
    expect(reorders).toEqual([]);
    expect(listed()).toEqual(DEFAULT);
  });

  test("a saved order is the order whatever the current provider and whether collapsed", async () => {
    const saved = ["deepseek", "kimi", "mimo", "glm"];
    const expanded = await mount({ rows: allCards(), current: glm, expanded: true, order: saved });
    expect(expanded.listed()).toEqual(saved);
    // Collapsed keeps that order, minus what is hidden.
    const collapsed = await mount({ rows: allCards(), current: glm, order: saved, hidden: ["deepseek"] });
    expect(collapsed.listed()).toEqual(["kimi", "mimo", "glm"]);
    // A provider the order does not know comes last.
    const unlisted = await mount({ rows: [...allCards(), row({ id: "bare", label: "Bare" })], expanded: true, order: saved });
    expect(unlisted.frame().indexOf("DeepSeek")).toBeLessThan(unlisted.frame().indexOf("Bare"));
  });

  test("a drag while collapsed moves the listed providers only: hidden ones keep their places", async () => {
    const { drag, reorders, listed, click } = await mount({
      rows: allCards(),
      current: glm,
      hidden: ["mimo"],
      order: ["glm", "kimi", "mimo", "deepseek"],
    });
    expect(listed()).toEqual(["glm", "kimi", "deepseek"]);
    await drag("Zhipu AI Coding Plan", "DeepSeek");
    expect(listed()).toEqual(["kimi", "deepseek", "glm"]);
    expect(reorders.at(-1)).toEqual(["kimi", "deepseek", "mimo", "glm"]);
    await click("OMO-balance");
    expect(listed()).toEqual(["kimi", "deepseek", "mimo", "glm"]);
  });
});

describe("QuotaSidebar lifecycle and color", () => {
  test("re-reads on server announcements and unsubscribes when unmounted", async () => {
    let reads = 0;
    const { store, watchers, setup } = await mount({ rows: [], read: async () => (reads += 1, nothing()) });
    expect(watchers).toHaveLength(1);
    await store.refresh();
    expect(reads).toBe(2);

    await setup.dispose();
    setups.length = 0;
    expect(watchers).toHaveLength(0);
  });

  test("draws every bar as dark blocks plus lighter blocks, all gray", async () => {
    const { setup, switchTheme } = await mount({ rows: [...allCards(), row({ id: "bare", label: "Bare", windows: [window("5h", 50)] })], current: glm, expanded: true });
    const spans = () => setup.captureSpans().lines.flatMap((line) => line.spans).filter((span) => span.text !== "");
    const allowed = [base, muted, track];
    for (const span of spans()) {
      expect(allowed.some((color) => color.equals(span.fg)), `unexpected color on ${JSON.stringify(span.text)}`).toBe(true);
    }
    const bars = spans().filter((span) => /^▆+$/.test(span.text));
    // Never the default text color; the remaining quota is the theme's gray …
    expect(bars.some((span) => span.fg.equals(muted))).toBe(true);
    // … and the spent part the same gray lightened toward the sidebar background.
    expect(bars.some((span) => span.fg.equals(track))).toBe(true);
    expect(track.equals(muted)).toBe(false);
    expect(track.toInts()).toEqual([95, 95, 95, 255]);
    // A full bar (Kimi at 100%) is the theme's gray only; an unreadable one (MiMo) is the
    // lighter gray only; a half-full one (Bare) is twelve of each.
    expect(bars.filter((span) => span.text.length === 24 && span.fg.equals(muted))).toHaveLength(1);
    expect(bars.filter((span) => span.text.length === 24 && span.fg.equals(track))).toHaveLength(1);
    expect(bars.filter((span) => span.text.length === 12)).toHaveLength(2);

    // …and a theme switch recolors text and bars alike.
    await switchTheme(otherTheme);
    expect(spans().some((span) => span.text.includes("OMO") && span.fg.equals(otherTheme.text.base))).toBe(true);
    expect(spans().some((span) => /^▆+$/.test(span.text) && span.fg.equals(otherTheme.text.muted))).toBe(true);
  });
});

describe("paletteOf", () => {
  test("reads the default text color and the muted gray, and lightens the gray for the spent part", () => {
    expect(paletteOf(fakeTheme)).toEqual({ text: base, muted, track });
    // Halfway in every channel, also on a light surface (the gray grows paler, not darker).
    expect(lighten(color(100, 100, 100), color(255, 255, 255)).toInts()).toEqual([178, 178, 178, 255]);
    expect(lighten(color(100, 100, 100), color(0, 0, 0)).toInts()).toEqual([50, 50, 50, 255]);
  });
});
