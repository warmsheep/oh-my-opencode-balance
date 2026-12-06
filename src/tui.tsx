/**
 * Plugin entry (the package's `./tui` export): claims the session side panel and registers
 * the `/balance` command. TUI-only by design — configure it in cli.json, not opencode.json.
 */
import type { Context } from "@opencode/plugin/tui/context";
import { Plugin } from "@opencode/plugin/tui";
import { Show, createMemo } from "solid-js";

import { readCatalog, watchConnections } from "./catalog";
import { currentModel } from "./current";
import { PANEL_NAME, PLUGIN_ID } from "./ids";
import { BalancePanel } from "./panel";
import { opencodeConfigDir, readMimoCookie } from "./quota/mimoCookie";
import type { ResolveInput } from "./quota/resolve";
import { createBalanceStore } from "./store";

const COMMAND_GROUP = "额度";
const COMMANDS = {
  toggle: `${PLUGIN_ID}.toggle`,
  refresh: `${PLUGIN_ID}.refresh`,
} as const;

/** Everything `resolveSources` needs, read from the connected server and the local config dir. */
async function readConnectedProviders(context: Pick<Context, "client" | "data" | "location">): Promise<ResolveInput> {
  const location = context.location ?? context.data.location.default();
  const [providers, integrations, credentials] = await Promise.all([
    readCatalog(context.data.location.provider, location),
    readCatalog(context.data.location.integration, location),
    context.client.credential.list(),
  ]);
  return {
    providers,
    integrations,
    credentials,
    env: process.env,
    mimoCookie: readMimoCookie(opencodeConfigDir()),
  };
}

/** Open the panel in the current session, or close it when it is already the active one. */
function togglePanel(context: Context): void {
  if (context.ui.panel.current()?.name === PANEL_NAME) {
    context.ui.panel.close();
    return;
  }
  // panel.open only works inside a session; elsewhere say why nothing happened.
  if (!context.ui.panel.open(PANEL_NAME)) {
    context.ui.toast.show({ message: "请先打开一个会话，再查看额度与余额", variant: "info" });
  }
}

export default Plugin.define({
  id: PLUGIN_ID,
  setup(context) {
    const store = createBalanceStore({ read: () => readConnectedProviders(context) });
    const current = createMemo(() => currentModel(context));
    const currentLocation = () => context.location ?? context.data.location.default();

    context.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Show when={panel.name === PANEL_NAME}>
          <BalancePanel
            panel={panel}
            store={store}
            current={current}
            theme={() => context.theme}
            keymap={context.keymap}
            watch={(handler) => watchConnections(context.data, currentLocation, handler)}
          />
        </Show>
      ),
    });

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: COMMANDS.toggle,
          title: "额度与余额面板",
          group: COMMAND_GROUP,
          palette: true,
          slash: { name: "balance", aliases: ["quota"] },
          run: () => togglePanel(context),
        },
        {
          id: COMMANDS.refresh,
          title: "刷新额度与余额",
          group: COMMAND_GROUP,
          palette: true,
          run: () => void store.refresh(),
        },
      ],
    }));
  },
});
