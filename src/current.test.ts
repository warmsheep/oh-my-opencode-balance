import type { Context } from "@opencode/plugin/tui/context";
import type { ModelInfo, ProviderInfo } from "@opencode/client";
import { describe, expect, test } from "bun:test";

import { currentModel } from "./current";

type Host = Pick<Context, "ui" | "data" | "location">;

const provider = { id: "zhipuai-coding-plan", name: "Zhipu AI Coding Plan", activation: "auto", package: "x" } as ProviderInfo;
const model = {
  id: "zhipuai-coding-plan/glm-5.4",
  modelID: "glm-5.4",
  providerID: "zhipuai-coding-plan",
  name: "GLM-5.4",
} as ModelInfo;
const here = { directory: "/work/project", workspaceID: "w1" };
const there = { directory: "/default" };

function host(input: {
  selected?: { providerID: string; modelID: string; variant?: string };
  location?: Context["location"];
  providers?: ProviderInfo[];
  models?: ModelInfo[];
}): Host {
  return {
    ui: { model: { current: () => input.selected } },
    location: input.location,
    data: {
      location: {
        default: () => there,
        provider: { list: () => input.providers },
        model: { list: () => input.models },
      },
    },
  } as unknown as Host;
}

describe("currentModel", () => {
  test("resolves the selected model's provider and model names from the catalogs", () => {
    expect(currentModel(host({ selected: { providerID: "zhipuai-coding-plan", modelID: "glm-5.4" }, providers: [provider], models: [model] }))).toEqual({
      providerID: "zhipuai-coding-plan",
      providerName: "Zhipu AI Coding Plan",
      modelID: "glm-5.4",
      modelName: "GLM-5.4",
    });
  });

  test("matches a catalog entry by its canonical id too", () => {
    const byID = currentModel(host({ selected: { providerID: "zhipuai-coding-plan", modelID: "zhipuai-coding-plan/glm-5.4" }, models: [model] }));
    expect(byID?.modelName).toBe("GLM-5.4");
  });

  test("falls back to raw ids when the catalogs have nothing", () => {
    expect(currentModel(host({ selected: { providerID: "acme", modelID: "acme-1" } }))).toEqual({
      providerID: "acme",
      providerName: "acme",
      modelID: "acme-1",
      modelName: "acme-1",
    });
  });

  test("is undefined without a selected model", () => {
    expect(currentModel(host({}))).toBeUndefined();
  });

  test("reads the plugin's own location, else the default one", () => {
    const seen: unknown[] = [];
    const record = {
      location: undefined,
      data: {
        location: {
          default: () => there,
          provider: { list: (location: unknown) => (seen.push(location), [provider]) },
          model: { list: () => [] },
        },
      },
    } as unknown as Host;
    currentModel({ ...record, ui: { model: { current: () => ({ providerID: "x", modelID: "y" }) } } } as Host);
    expect(seen).toEqual([there]);
    currentModel({ ...record, location: here, ui: { model: { current: () => ({ providerID: "x", modelID: "y" }) } } } as Host);
    expect(seen).toEqual([there, here]);
  });
});
