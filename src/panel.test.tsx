import type { Context, KeymapLayer, PanelInput } from "@opencode/plugin/tui/context";
import type { ResolvedTheme } from "@opencode/theme/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { afterEach, describe, expect, test } from "bun:test";
import { createSignal } from "solid-js";

import type { CurrentModel } from "./current";
import { displayWidth, formatClock } from "./quota/display";
import type { ResolveInput } from "./quota/resolve";
import type { ProviderQuota, QuotaWindow } from "./quota/types";
import { BalancePanel, paletteOf } from "./panel";
import { createBalanceStore } from "./store";

type Setup = Awaited<ReturnType<typeof testRender>>;

const setups: Setup[] = [];
afterEach(async () => {
  for (const setup of setups.splice(0)) {
    await setup.dispose();
  }
});

const color = (r: number, g: number, b: number) => RGBA.fromInts(r, g, b, 255);

/** Only the tokens `paletteOf` reads; colors are deliberately distinct to tell spans apart. */
function themeOf(text: RGBA, border: RGBA): ResolvedTheme {
  return {
    text: {
      base: text,
      muted: color(170, 170, 170),
      faint: color(119, 119, 119),
      action: { primary: { base: color(0, 255, 255) } },
      feedback: {
        success: { base: color(0, 255, 0) },
        warning: { base: color(255, 255, 0) },
        error: { base: color(255, 0, 0) },
      },
    },
    border: { base: border },
    scrollbar: { base: color(90, 90, 90) },
    background: { base: color(8, 8, 8), raised: { base: color(17, 17, 17), high: color(34, 34, 34) } },
  } as unknown as ResolvedTheme;
}

const fakeTheme = themeOf(color(255, 255, 255), color(68, 68, 68));
const otherTheme = themeOf(color(255, 128, 0), color(96, 96, 96));

const window = (kind: QuotaWindow["kind"], remainingPercent: number, resetAt: string | null = null): QuotaWindow => ({
  kind,
  usedPercent: 100 - remainingPercent,
  remainingPercent,
  used: null,
  limit: null,
  remaining: null,
  resetAt,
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

const kimi: CurrentModel = {
  providerID: "kimi-code-plan-cn",
  providerName: "Kimi For Coding (kimi.com)",
  modelID: "kimi-k2.6",
  modelName: "Kimi K2.6",
};
const kimiCard = () =>
  row({
    id: "kimi",
    label: "Kimi For Coding (kimi.com)",
    providerIDs: ["kimi-code-plan-cn"],
    plan: "Allegro",
    windows: [window("5h", 83, "2026-01-01T13:05:00Z"), window("weekly", 12)],
  });

const nothing = async (): Promise<ResolveInput> => ({ providers: [], integrations: [], credentials: [], mimoCookie: null });
const NOW = Date.UTC(2026, 0, 1, 9, 5);

async function mount(input: {
  rows: ProviderQuota[];
  read?: () => Promise<ResolveInput>;
  current?: CurrentModel;
  width?: number;
  height?: number;
}) {
  const layers: KeymapLayer[] = [];
  const keymap = { layer: (factory: () => KeymapLayer) => void layers.push(factory()) } as unknown as Context["keymap"];
  const store = createBalanceStore({
    read: input.read ?? nothing,
    fetchQuota: async () => ({ rows: input.rows, lastGood: new Map() }),
    now: () => NOW,
  });
  // The slot's `width` is a reactive getter on the host; mirror that with a signal.
  const watchers: Array<() => void> = [];
  const watch = (handler: () => void) => {
    watchers.push(handler);
    return () => void watchers.splice(watchers.indexOf(handler), 1);
  };
  const [width, setWidth] = createSignal(input.width ?? 64);
  const [theme, setTheme] = createSignal(fakeTheme);
  const height = input.height ?? 30;
  const panel: PanelInput = {
    name: "oh-my-opencode-balance.panel",
    sessionID: "ses_test",
    get width() {
      return width();
    },
    presentation: "panel",
    focused: true,
    focus: () => {},
    close: () => {},
    toggleFullscreen: () => {},
  };
  const setup = await testRender(
    () => (
      <BalancePanel
        panel={panel}
        store={store}
        current={() => input.current}
        theme={theme}
        keymap={keymap}
        watch={watch}
      />
    ),
    { width: width(), height },
  );
  setups.push(setup);
  await setup.waitFor(() => store.updatedAt() !== null);
  await setup.renderOnce();
  return {
    setup,
    store,
    layers,
    watchers,
    frame: () => setup.captureCharFrame(),
    lines: () => setup.captureCharFrame().split("\n"),
    spans: () => setup.captureSpans(),
    resize: async (next: number) => {
      setWidth(next);
      setup.resize(next, height);
      await setup.renderOnce();
    },
    switchTheme: async (next: ResolvedTheme) => {
      setTheme(next);
      await setup.renderOnce();
    },
  };
}

const index = (text: string, part: string): number => text.indexOf(part);
/** Display column of `part` (CJK glyphs are two columns wide, unlike JS string indices). */
const column = (text: string, part: string): number => displayWidth(text.slice(0, text.indexOf(part)));

describe("BalancePanel", () => {
  test("shows the title, updated time and the current provider in its header", async () => {
    const { lines } = await mount({
      rows: [],
      current: { providerID: "zhipuai-coding-plan", providerName: "Zhipu AI Coding Plan", modelID: "glm-5.4", modelName: "GLM-5.4" },
    });
    const header = lines();
    expect(header[0]).toContain("额度与余额");
    expect(header[0]).toContain(`${formatClock(NOW)} 更新`);
    expect(header[1]).toContain("Zhipu AI Coding Plan");
    expect(header[1]).toContain("GLM-5.4");
  });

  test("says so when no model is selected", async () => {
    const { frame } = await mount({ rows: [] });
    expect(frame()).toContain("尚未选择模型");
  });

  test("explains an empty provider list", async () => {
    const { frame } = await mount({ rows: [] });
    expect(frame()).toContain("未检测到已连接的供应商");
  });

  test("renders one card per row with 5h / 7d / 30d bars, reset times and the balance", async () => {
    const { frame } = await mount({
      current: kimi,
      rows: [
        row({
          id: "zhipuai-coding-plan",
          label: "Zhipu AI Coding Plan",
          providerIDs: ["zhipuai-coding-plan"],
          plan: "Lite",
          windows: [window("5h", 62.5, "2026-01-01T12:17:00Z"), window("weekly", 83.1), window("monthly", 95)],
        }),
        row({ id: "deepseek", label: "DeepSeek", balance: { total: 110, currency: "CNY" } }),
        kimiCard(),
      ],
    });
    const text = frame();
    expect(text).toContain("Zhipu AI Coding Plan · Lite");
    expect(text).toContain("DeepSeek");
    for (const label of ["5h", "7d", "30d", "余额"]) {
      expect(text).toContain(label);
    }
    // Whole percents, rounded down like the status bar of oh-my-dashboard.
    expect(text).toContain(" 62%");
    expect(text).toContain(" 83%");
    expect(text).toContain(" 95%");
    expect(text).toContain("¥110.00");
    // 30-cell bars at this width (64 − 7 pane chrome − 11 row chrome − 16 reset caption): 62.5% → 19 filled.
    expect(text).toContain("█".repeat(19) + "░".repeat(11));
    expect(text).toContain("3小时后重置");
    // The current provider's card comes first and is the only one marked as such.
    expect(index(text, "当前 · Kimi For Coding (kimi.com) · Allegro")).toBeLessThan(index(text, "Zhipu AI Coding Plan · Lite"));
    expect(text.match(/当前 ·/g)).toHaveLength(1);
  });

  test("keeps the percent column aligned when a row has no reset time", async () => {
    const { lines } = await mount({ rows: [kimiCard()] });
    const row5h = lines().find((line) => line.includes("5h")) ?? "";
    const row7d = lines().find((line) => line.includes("7d")) ?? "";
    expect(row5h).toContain("重置");
    expect(row7d).not.toContain("重置");
    expect(column(row5h, "%")).toBe(column(row7d, "%"));
  });

  test("lists connected providers it cannot query", async () => {
    const { frame } = await mount({
      rows: [],
      read: async () => ({
        providers: [{ id: "openai", name: "OpenAI", activation: "auto", integrationID: "openai" }],
        integrations: [{ id: "openai", connections: [{ type: "credential", id: "c", label: "OAuth", method: "oauth" }] }],
        credentials: [],
        mimoCookie: null,
      }),
    });
    expect(frame()).toContain("暂不支持额度查询：OpenAI");
  });

  test("shows the failure, and keeps the last successful numbers marked stale", async () => {
    const { frame } = await mount({
      // Wide enough for the longest message to stay on one row.
      width: 84,
      rows: [
        row({ id: "kimi", label: "Kimi", error: "网络请求超时，请检查网络连接", stale: true, windows: [window("5h", 42)] }),
        row({ id: "deepseek", label: "DeepSeek", error: "接口返回 HTTP 401（密钥可能已失效）" }),
      ],
    });
    const text = frame();
    expect(text).toContain("查询失败：网络请求超时，请检查网络连接（以上为上次成功的数据）");
    expect(text).toContain("~42%");
    expect(text).toContain("查询失败：接口返回 HTTP 401（密钥可能已失效）");
    // A failed row without cached numbers has nothing to show but the failure.
    const deepseekCard = text.slice(index(text, "┌─DeepSeek"));
    expect(deepseekCard.slice(0, index(deepseekCard, "└"))).not.toContain("%");
  });

  test("a connected provider without quota data says so instead of drawing an empty card", async () => {
    const { frame } = await mount({ rows: [row({ id: "opencode", label: "OpenCode API" })] });
    expect(frame()).toContain("暂无额度数据");
  });

  test("binds r / f / escape as inline keys while the panel owns input", async () => {
    const { layers } = await mount({ rows: [] });
    expect(layers).toHaveLength(1);
    // Inline (id-less) commands: the palette command of the same name keeps its id unambiguous.
    expect(layers[0]?.commands?.map((command) => [command.bind, command.id])).toEqual([
      ["r", undefined],
      ["f", undefined],
      ["escape", undefined],
    ]);
  });

  test("re-reads when the server announces a provider or credential change, only while mounted", async () => {
    let reads = 0;
    const { store, watchers, setup } = await mount({ rows: [], read: async () => (reads += 1, await nothing()) });
    expect(watchers).toHaveLength(1);
    expect(reads).toBe(1);

    watchers[0]?.();
    await store.refresh();
    expect(reads).toBe(2);

    await setup.dispose();
    setups.length = 0;
    expect(watchers).toHaveLength(0);
  });

  test("fetches once on mount and fetches again when the store refreshes", async () => {
    let reads = 0;
    const { store } = await mount({ rows: [], read: async () => (reads += 1, await nothing()) });
    expect(reads).toBe(1);
    await store.refresh();
    expect(reads).toBe(2);
  });
});

describe("BalancePanel layout", () => {
  test("follows the pane width: reset captions move under the bars and the bar shrinks", async () => {
    const { lines, resize } = await mount({ rows: [kimiCard()] });
    const wide = lines().find((line) => line.includes("5h")) ?? "";
    expect(wide).toContain("4小时后重置");

    await resize(40);
    const narrow = lines();
    const bar = narrow.findIndex((line) => line.includes("5h"));
    expect(narrow[bar]).not.toContain("重置");
    expect(narrow[bar + 1]).toContain("4小时后重置");
    // 22-cell bars at this width (40 − 7 − 11): 83% → 18 filled.
    expect(narrow[bar]).toContain("█".repeat(18) + "░".repeat(4));

    await resize(64);
    expect(lines().find((line) => line.includes("5h"))).toContain("4小时后重置");
  });

  test("keeps every line inside a very narrow pane", async () => {
    const { lines } = await mount({
      width: 30,
      rows: [row({ ...kimiCard(), windows: [window("5h", 20, "2026-01-01T10:00:00Z")] })],
    });
    // 12-cell bars (30 − 7 − 11): 20% → 2 filled.
    expect(lines().find((line) => line.includes("5h"))).toContain("█".repeat(2) + "░".repeat(10));
    for (const line of lines()) {
      expect(line.length).toBeLessThanOrEqual(30);
    }
  });

  test("drops the model name from the header in a narrow pane instead of truncating twice", async () => {
    const { lines, resize } = await mount({ current: kimi, rows: [] });
    expect(lines()[1]).toContain("Kimi K2.6");
    await resize(40);
    expect(lines()[1]).toContain("Kimi For Coding (kimi.com)");
    expect(lines()[1]).not.toContain("K2.6");
    expect(lines()[1]).not.toContain("…");
  });

  test("degrades the card title: plan first, then the current marker, then inside the card", async () => {
    const { frame, resize } = await mount({ current: kimi, rows: [kimiCard()] });
    expect(frame()).toContain("┌─当前 · Kimi For Coding (kimi.com) · Allegro");

    await resize(44);
    expect(frame()).toContain("┌─当前 · Kimi For Coding (kimi.com)─");
    expect(frame()).not.toContain("Allegro");

    await resize(40);
    expect(frame()).toContain("┌─Kimi For Coding (kimi.com)─");

    await resize(30);
    expect(frame()).not.toContain("┌─Kimi");
    // 23 content columns: the 26-column label wraps inside the card instead of being dropped.
    expect(frame().replace(/\s+/g, "")).toContain("│KimiForCoding(kimi.co││m)│");
  });

  test("re-colours when the theme changes", async () => {
    const { spans, switchTheme } = await mount({ rows: [] });
    const titleColor = () => spans().lines.flatMap((line) => line.spans).find((span) => span.text === "额度与余额")?.fg;
    expect(titleColor()?.equals(fakeTheme.text.base)).toBe(true);
    await switchTheme(otherTheme);
    expect(titleColor()?.equals(otherTheme.text.base)).toBe(true);
  });
});

describe("paletteOf", () => {
  test("maps feedback levels, the accent, the scrollbar and both surfaces onto the theme", () => {
    const palette = paletteOf(fakeTheme);
    expect(palette.error).toBe(fakeTheme.text.feedback.error.base);
    expect(palette.accent).toBe(fakeTheme.text.action.primary.base);
    expect(palette.track).toBe(fakeTheme.background.raised.high);
    expect(palette.surface).toBe(fakeTheme.background.raised.base);
    expect(palette.surfaceFullscreen).toBe(fakeTheme.background.base);
    expect(palette.scrollbar).toBe(fakeTheme.scrollbar.base);
  });
});
