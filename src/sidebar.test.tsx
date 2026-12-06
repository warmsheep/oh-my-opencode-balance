import type { ResolvedTheme } from "@opencode/theme/tui";
import { RGBA } from "@opentui/core";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createSignal } from "solid-js";

import type { CurrentModel } from "./current";
import { displayWidth } from "./quota/display";
import type { ResolveInput } from "./quota/resolve";
import type { ProviderQuota, QuotaWindow } from "./quota/types";
import { QuotaSidebar, paletteOf } from "./sidebar";
import { createBalanceStore } from "./store";

type Setup = Awaited<ReturnType<typeof testRender>>;
type Button = typeof MouseButtons.LEFT | typeof MouseButtons.RIGHT;

const setups: Setup[] = [];
afterEach(async () => {
  for (const setup of setups.splice(0)) {
    await setup.dispose();
  }
});

const color = (r: number, g: number, b: number) => RGBA.fromInts(r, g, b, 255);

/** Only the tokens `paletteOf` reads; colors are deliberately distinct to tell spans apart. */
function themeOf(text: RGBA, muted: RGBA): ResolvedTheme {
  return { text: { base: text, muted }, border: { base: color(68, 68, 68) } } as unknown as ResolvedTheme;
}

const base = color(255, 255, 255);
const muted = color(170, 170, 170);
const fakeTheme = themeOf(base, muted);
const otherTheme = themeOf(color(255, 128, 0), color(128, 128, 128));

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
  stale: false,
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

async function mount(input: {
  rows: ProviderQuota[];
  read?: () => Promise<ResolveInput>;
  current?: CurrentModel;
  expanded?: boolean;
}) {
  const [expanded, setExpanded] = createSignal(input.expanded ?? false);
  let toggles = 0;
  const watchers: Array<() => void> = [];
  const store = createBalanceStore({
    read: input.read ?? nothing,
    fetchQuota: async () => ({ rows: input.rows, lastGood: new Map() }),
    now: () => NOW,
  });
  const [theme, setTheme] = createSignal(fakeTheme);
  const setup = await testRender(
    () => (
      // The host's session sidebar: 42 columns, 2 columns of horizontal padding, then the
      // slot's own row box (gap 1, paddingRight 1).
      <box width={42} paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexShrink={0} gap={1} paddingRight={1}>
          <QuotaSidebar
            store={store}
            current={() => input.current}
            theme={theme}
            expanded={expanded}
            toggle={() => {
              toggles += 1;
              setExpanded(!expanded());
            }}
            watch={(handler) => {
              watchers.push(handler);
              return () => void watchers.splice(watchers.indexOf(handler), 1);
            }}
          />
        </box>
      </box>
    ),
    { width: 42, height: 26 },
  );
  setups.push(setup);
  // A round that cannot even read the connected providers never sets updatedAt.
  await setup.waitFor(() => store.updatedAt() !== null || store.readError() !== null);
  await setup.renderOnce();
  const lines = () => setup.captureCharFrame().split("\n");
  const headerRow = () => lines().find((line) => line.includes("额度与余额")) ?? "";
  // A captured frame holds one JS character per cell, but a CJK glyph still covers two
  // columns: every position below is a display column, never a JS index.
  const column = (line: string, part: string): number => displayWidth(line.slice(0, line.indexOf(part)));
  const rightBorder = (line: string): number => displayWidth(line.slice(0, line.lastIndexOf("│")));
  const click = async (part: string, button: Button = MouseButtons.LEFT) => {
    const header = headerRow();
    await setup.mockMouse.click(column(header, part), lines().indexOf(header), button);
    await setup.renderOnce();
  };
  return {
    setup,
    store,
    watchers,
    toggles: () => toggles,
    frame: () => setup.captureCharFrame(),
    lines,
    headerRow,
    column,
    rightBorder,
    click,
    switchTheme: async (next: ResolvedTheme) => {
      setTheme(next);
      await setup.renderOnce();
    },
  };
}

describe("QuotaSidebar header", () => {
  test("collapsed: an arrow, the title and the refresh button against the block's right edge", async () => {
    const { lines, headerRow, column, rightBorder } = await mount({ rows: [] });
    const header = headerRow();
    expect(header).toContain("│ ▸ 额度与余额");
    expect(column(header, "↻")).toBe(rightBorder(header) - 2);
    // The block is 37 columns wide (columns 2–38) inside the 42-column sidebar, and every one
    // of its rows ends on the same column.
    expect(column(header, "│")).toBe(2);
    expect(rightBorder(header)).toBe(38);
    for (const line of lines().filter((line) => line.includes("│"))) {
      expect(column(line, "│")).toBe(2);
      expect(rightBorder(line)).toBe(38);
    }
  });

  test("expanded: the arrow points down", async () => {
    const { headerRow } = await mount({ rows: [], expanded: true });
    expect(headerRow()).toContain("│ ▾ 额度与余额");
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
  test("clicking the header expands to every provider and collapses back", async () => {
    const { frame, click, toggles } = await mount({ rows: allCards(), current: glm });
    expect(frame()).not.toContain("DeepSeek");

    await click("额度与余额");
    expect(toggles()).toBe(1);
    const expanded = frame();
    expect(expanded).toContain("│ ▾ 额度与余额");
    expect(expanded).toContain("DeepSeek");
    expect(expanded.indexOf("Zhipu AI Coding Plan")).toBeLessThan(expanded.indexOf("Kimi For Coding"));

    await click("额度与余额");
    expect(toggles()).toBe(2);
    expect(frame()).not.toContain("DeepSeek");
  });

  test("clicking the refresh button re-reads without toggling", async () => {
    let reads = 0;
    const { click, toggles } = await mount({ rows: [], read: async () => (reads += 1, await nothing()) });
    await click("↻");
    expect(reads).toBe(2);
    expect(toggles()).toBe(0);
  });

  test("ignores clicks other than the primary button", async () => {
    const { click, toggles } = await mount({ rows: [] });
    await click("额度与余额", MouseButtons.RIGHT);
    await click("↻", MouseButtons.RIGHT);
    expect(toggles()).toBe(0);
  });
});

describe("QuotaSidebar rows", () => {
  test("collapsed lists only the current provider, marked with ▸", async () => {
    const { lines, frame } = await mount({ rows: allCards(), current: glm });
    // CJK glyphs cover two columns but are captured as one character: lines holding them
    // are correspondingly shorter as strings.
    expect(lines().slice(1, 8)).toEqual([
      "  ┌───────────────────────────────────┐   ",
      "  │                                   │   ",
      "  │ ▸ 额度与余额                    ↻ │   ",
      "  │ ▸ Zhipu AI Coding Plan · pro      │   ",
      "  │   5h   █████████████░░░░░░░   62% │   ",
      "  │   7d   █████████████████░░░   83% │   ",
      "  │                                   │   ",
    ]);
    for (const other of ["Kimi For Coding", "Xiaomi Token Plan", "DeepSeek"]) {
      expect(frame()).not.toContain(other);
    }
  });

  test("expanded lists every provider with its state glyph, balance, failure or emptiness", async () => {
    const { frame } = await mount({ rows: [...allCards(), row({ id: "opencode", label: "OpenCode API" })], current: glm, expanded: true });
    const text = frame();
    expect(text).toContain("│ • Kimi For Coding (kimi.com)      │");
    expect(text).toContain("│   5h   ████████████████████  100% │");
    expect(text).toContain("│ ! Xiaomi Token Plan (China)       │");
    expect(text).toContain("│   接口返回 HTTP 401（Cookie 可能… │");
    expect(text).toContain("│ • DeepSeek                        │");
    expect(text).toContain("│   余额 ¥110.00");
    expect(text).toContain("│ · OpenCode API                    │");
    expect(text).toContain("│        暂无额度数据");
    // The unsupported footer is not shown when nothing is unsupported.
    expect(text).not.toContain("暂不支持：");
  });

  test("keeps the percent column aligned and stale numbers marked", async () => {
    const { frame } = await mount({
      current: glm,
      expanded: true,
      rows: [
        row({
          id: "glm",
          label: "GLM",
          providerIDs: ["zhipuai-coding-plan"],
          stale: true,
          windows: [window("5h", 62.5), window("weekly", 0.4), window("monthly", 100)],
        }),
        deepseekCard(),
      ],
    });
    expect(frame()).toContain("│   5h   █████████████░░░░░░░  ~62% │");
    // 0.4% reads as "~0%" but keeps a visible sliver of bar.
    expect(frame()).toContain("│   7d   █░░░░░░░░░░░░░░░░░░░   ~0% │");
    // Labels are padded to five columns, so "30d" is followed by two where "5h" has three.
    expect(frame()).toContain(`│   30d  ${"█".repeat(20)} ~100% │`);
  });

  test("keeps long names and messages on one row inside the block", async () => {
    const { frame, lines, column, rightBorder } = await mount({
      expanded: true,
      rows: [
        // The renderer cuts an over-long name in the middle, keeping head and tail.
        row({ id: "long", label: "A Very Long Provider Name That Cannot Fit The Sidebar Column", windows: [window("5h", 50)] }),
        // A failure message is cut at the end so nothing of its start is lost.
        row({ id: "boom", label: "Boom", error: "接口错误：" + "x".repeat(60) }),
      ],
    });
    expect(frame()).toContain("│ • A Very Long Pr...Sidebar Column │");
    expect(frame()).toMatch(/│   接口错误：x+… /);
    for (const line of lines().filter((line) => line.includes("│"))) {
      expect(column(line, "│")).toBe(2);
      expect(rightBorder(line)).toBe(38);
    }
  });

  test("explains an empty, unreadable or unsupported state", async () => {
    const empty = await mount({ rows: [] });
    expect(empty.frame()).toContain("未检测到已连接的供应商");

    const unreadable = await mount({
      rows: [],
      read: async () => {
        throw new Error("offline");
      },
    });
    expect(unreadable.frame()).toContain("读取失败：offline");

    const unsupported = await mount({
      rows: allCards(),
      current: { providerID: "openai", providerName: "OpenAI", modelID: "gpt", modelName: "GPT" },
    });
    expect(unsupported.frame()).toContain("当前供应商暂不支持额度查询");
    expect(unsupported.frame()).not.toContain("Zhipu AI Coding Plan");
  });

  test("lists unsupported providers only while expanded", async () => {
    const read = async (): Promise<ResolveInput> => ({
      providers: [{ id: "strata", name: "Strata (local)", activation: "enabled" }],
      integrations: [],
      credentials: [],
      mimoCookie: null,
    });
    const collapsed = await mount({ rows: [glmCard()], current: glm, read });
    expect(collapsed.frame()).not.toContain("暂不支持：");
    const expanded = await mount({ rows: [glmCard()], current: glm, read, expanded: true });
    expect(expanded.frame()).toContain("暂不支持：Strata (local)");
  });
});

describe("QuotaSidebar lifecycle and color", () => {
  test("re-reads on server announcements and unsubscribes when unmounted", async () => {
    let reads = 0;
    const { store, watchers, setup } = await mount({ rows: [], read: async () => (reads += 1, await nothing()) });
    expect(watchers).toHaveLength(1);
    await store.refresh();
    expect(reads).toBe(2);

    await setup.dispose();
    setups.length = 0;
    expect(watchers).toHaveLength(0);
  });

  test("uses only the default text color and its muted gray, and follows theme switches", async () => {
    const { setup, switchTheme } = await mount({ rows: allCards(), current: glm, expanded: true });
    const spans = () => setup.captureSpans().lines.flatMap((line) => line.spans).filter((span) => span.text !== "");
    const allowed = [base, muted, fakeTheme.border.base];
    for (const span of spans()) {
      expect(allowed.some((color) => color.equals(span.fg)), `unexpected color on ${JSON.stringify(span.text)}`).toBe(true);
    }
    // Bars prove the two grays are really used: the filled part is the default text color.
    expect(spans().some((span) => span.text.includes("█") && span.fg.equals(base))).toBe(true);

    await switchTheme(otherTheme);
    expect(spans().some((span) => span.text.includes("额") && span.fg.equals(otherTheme.text.base))).toBe(true);
  });
});

describe("paletteOf", () => {
  test("reads only the neutral tokens", () => {
    expect(paletteOf(fakeTheme)).toEqual({ text: base, muted, border: fakeTheme.border.base });
  });
});
