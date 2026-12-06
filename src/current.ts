import type { Context } from "@opencode/plugin/tui/context";

import { cleanText } from "./quota/net";

/** The prompt's selected model, with display names resolved from opencode's catalogs. */
export interface CurrentModel {
  providerID: string;
  providerName: string;
  modelID: string;
  modelName: string;
}

/**
 * Read the selected model and look up human-readable names for it. Call it inside a Solid
 * computation: `ui.model.current()` is reactive, so the result follows model switches.
 * undefined when no model is selected.
 */
export function currentModel(context: Pick<Context, "ui" | "data" | "location">): CurrentModel | undefined {
  const model = context.ui.model.current();
  if (model === undefined) {
    return undefined;
  }
  const location = context.location ?? context.data.location.default();
  const provider = context.data.location.provider.list(location)?.find((entry) => entry.id === model.providerID);
  // Catalog entries carry both a canonical `id` and the vendor's `modelID`; match either.
  const info = context.data.location.model
    .list(location)
    ?.find((entry) => entry.providerID === model.providerID && (entry.id === model.modelID || entry.modelID === model.modelID));
  return {
    providerID: model.providerID,
    providerName: cleanText(provider?.name ?? model.providerID, 60),
    modelID: model.modelID,
    modelName: cleanText(info?.name ?? model.modelID, 60),
  };
}
