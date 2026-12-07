/**
 * Plugin entry (the package's `./tui` export): contributes the quota block to the session
 * sidebar. TUI-only by design — configure it in cli.json, not opencode.json.
 */
import { Plugin } from "@opencode/plugin/tui";
import type { Context } from "@opencode/plugin/tui/context";
import { createMemo } from "solid-js";

import { readCatalog, watchConnections } from "./catalog";
import { currentModel } from "./current";
import { PLUGIN_ID } from "./ids";
import { opencodeConfigDir, readMimoCookie } from "./quota/mimoCookie";
import type { ResolveInput } from "./quota/resolve";
import { QuotaSidebar } from "./sidebar";
import { createBalanceStore } from "./store";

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

export default Plugin.define({
  id: PLUGIN_ID,
  setup(context) {
    const store = createBalanceStore({ read: () => readConnectedProviders(context) });
    const current = createMemo(() => currentModel(context));
    const currentLocation = () => context.location ?? context.data.location.default();
    // Which providers are listed, in what order and which are hidden: the host persists all of it across restarts.
    const [sidebar, updateSidebar] = context.storage.store("sidebar", {
      initial: { expanded: false, order: [] as string[], hidden: [] as string[] },
    });

    context.ui.slot({
      append: "sidebar.content",
      render: () => (
        <QuotaSidebar
          store={store}
          current={current}
          theme={() => context.theme}
          expanded={() => sidebar.expanded}
          toggle={() =>
            void updateSidebar((draft) => {
              draft.expanded = !draft.expanded;
            })
          }
          order={() => sidebar.order}
          reorder={(order) =>
            void updateSidebar((draft) => {
              draft.order = [...order];
            })
          }
          hidden={() => sidebar.hidden}
          toggleHidden={(id) =>
            void updateSidebar((draft) => {
              // A state stored before hiding existed has no list yet.
              const hidden = draft.hidden ?? [];
              draft.hidden = hidden.includes(id) ? hidden.filter((row) => row !== id) : [...hidden, id];
            })
          }
          watch={(handler) => watchConnections(context.data, currentLocation, handler)}
        />
      ),
    });
  },
});
