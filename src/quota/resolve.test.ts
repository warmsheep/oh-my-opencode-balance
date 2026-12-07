import { describe, expect, test } from "bun:test";
import type { CredentialEntry, IntegrationInfo, ProviderInfo } from "@opencode/client";

import { resolveSources } from "./resolve";

const key = (id: string, integrationID: string, value = "sk-test"): CredentialEntry => ({
  id,
  integrationID,
  label: "API key",
  active: true,
  value: { type: "key", key: value },
});

const oauth = (id: string, integrationID: string): CredentialEntry => ({
  id,
  integrationID,
  label: "OAuth",
  active: true,
  value: { type: "oauth", methodID: "device", refresh: "r", access: "a", expires: 0 },
});

const credentialConnection = (id: string): IntegrationInfo["connections"][number] => ({
  type: "credential",
  id,
  label: "API key",
  method: "key",
});

const integration = (
  id: string,
  connections: IntegrationInfo["connections"] = [],
): Pick<IntegrationInfo, "id" | "connections"> => ({ id, connections });

const provider = (
  id: string,
  fields: Partial<Pick<ProviderInfo, "integrationID" | "activation">> = {},
): Pick<ProviderInfo, "id" | "name" | "activation" | "integrationID"> => ({
  id,
  name: id.toUpperCase(),
  activation: "auto",
  ...fields,
});

const base = {
  integrations: [
    integration("deepseek", [credentialConnection("c-deep")]),
    integration("opencode", [credentialConnection("c-console")]),
    integration("opencode-go", [credentialConnection("c-go")]),
    integration("kimi-code-plan-cn", [credentialConnection("c-kimi")]),
    integration("openai", [credentialConnection("c-openai")]),
    integration("zhipuai-coding-plan"),
  ],
  credentials: [
    key("c-deep", "deepseek"),
    key("c-console", "opencode", "sk-console"),
    key("c-go", "opencode-go", "sk-go"),
    key("c-kimi", "kimi-code-plan-cn"),
    oauth("c-openai", "openai"),
  ],
  mimoCookie: null,
};

describe("resolveSources", () => {
  test("walks provider → integration connection → credential key → adapter", () => {
    const resolved = resolveSources({ ...base, providers: [provider("deepseek", { integrationID: "deepseek" })] });
    expect(resolved.sources).toEqual([
      { id: "deepseek", label: "DEEPSEEK", providerIDs: ["deepseek"], fetch: expect.any(Function), secret: "sk-test" },
    ]);
    expect(resolved.unsupported).toEqual([]);
  });

  test("a provider named like its integration prefers that integration's credential", () => {
    const resolved = resolveSources({
      ...base,
      providers: [
        provider("opencode", { integrationID: "opencode" }),
        provider("opencode-go", { integrationID: "opencode" }),
      ],
    });
    expect(resolved.sources.map((source) => [source.id, source.secret])).toEqual([
      ["opencode-go", "sk-console"],
      ["opencode-go", "sk-go"],
    ]);
  });

  test("providers sharing adapter and key merge into one neutral row", () => {
    const credentials = base.credentials.map((entry) =>
      entry.id === "c-console" ? { ...entry, value: { type: "key" as const, key: "sk-go" } } : entry,
    );
    const resolved = resolveSources({
      ...base,
      credentials,
      providers: [provider("opencode", { integrationID: "opencode" }), provider("opencode-go", { integrationID: "opencode" })],
    });
    expect(resolved.sources).toHaveLength(1);
    expect(resolved.sources[0]).toMatchObject({ id: "opencode-go", label: "OpenCode Go", providerIDs: ["opencode", "opencode-go"] });
  });

  test("OAuth-only and unknown providers are reported unsupported", () => {
    const resolved = resolveSources({
      ...base,
      providers: [provider("openai", { integrationID: "openai" }), provider("zai-coding-plan", { activation: "enabled" })],
    });
    expect(resolved.sources).toEqual([]);
    expect(resolved.unsupported).toEqual(["OPENAI", "ZAI-CODING-PLAN"]);
  });

  test("each MiniMax platform resolves through its own integration to its own adapter", () => {
    const resolved = resolveSources({
      ...base,
      integrations: [
        integration("minimax-cn-coding-plan", [credentialConnection("c-minimax-cn")]),
        integration("minimax-coding-plan", [credentialConnection("c-minimax")]),
      ],
      credentials: [...base.credentials, key("c-minimax-cn", "minimax-cn-coding-plan", "sk-cn"), key("c-minimax", "minimax-coding-plan", "sk-global")],
      providers: [provider("minimax-cn-coding-plan"), provider("minimax-coding-plan")],
    });
    expect(resolved.sources.map((source) => [source.id, source.label, source.secret])).toEqual([
      ["minimax-cn", "MINIMAX-CN-CODING-PLAN", "sk-cn"],
      ["minimax", "MINIMAX-CODING-PLAN", "sk-global"],
    ]);
    expect(resolved.unsupported).toEqual([]);
  });

  test("skips disabled providers and providers that are merely listed without a connection", () => {
    const resolved = resolveSources({
      ...base,
      providers: [
        provider("deepseek", { integrationID: "deepseek", activation: "disabled" }),
        provider("zhipuai-coding-plan", { integrationID: "zhipuai-coding-plan" }),
      ],
    });
    expect(resolved).toEqual({ sources: [], unsupported: [] });
  });

  test("a needs_auth connection is unusable, an inactive credential is skipped", () => {
    const needsAuth: IntegrationInfo = {
      id: "deepseek",
      name: "DeepSeek",
      methods: [],
      connections: [{ ...credentialConnection("c-deep"), status: { status: "needs_auth", message: "re-login" } }],
    };
    expect(resolveSources({ ...base, integrations: [needsAuth], providers: [provider("deepseek", { integrationID: "deepseek" })] })).toEqual({
      sources: [],
      unsupported: ["DEEPSEEK"],
    });
    const inactive = base.credentials.map((entry) => (entry.id === "c-deep" ? { ...entry, active: false } : entry));
    expect(resolveSources({ ...base, credentials: inactive, providers: [provider("deepseek", { integrationID: "deepseek" })] }).sources).toEqual([]);
  });

  test("an env connection resolves through the injected environment", () => {
    const env = integration("deepseek", [{ type: "env", name: "DEEPSEEK_API_KEY" }]);
    const providers = [provider("deepseek", { integrationID: "deepseek" })];
    expect(resolveSources({ ...base, integrations: [env], providers, env: { DEEPSEEK_API_KEY: " from-env " } }).sources[0]?.secret).toBe("from-env");
    expect(resolveSources({ ...base, integrations: [env], providers }).sources).toEqual([]);
  });

  test("provider names from the server are shown without control characters", () => {
    const resolved = resolveSources({
      ...base,
      providers: [{ id: "strata", name: "Strata\nlocal\u001b[31m", activation: "enabled" }],
    });
    expect(resolved.unsupported).toEqual(["Strata local [31m"]);
  });

  test("MiMo needs the dashboard cookie: without it the provider is unsupported", () => {
    const xiaomi = integration("xiaomi-token-plan-cn", [credentialConnection("c-xiaomi")]);
    const providers = [provider("xiaomi-token-plan-cn", { integrationID: "xiaomi-token-plan-cn" })];
    const withoutCookie = resolveSources({ ...base, integrations: [xiaomi], providers, mimoCookie: null });
    expect(withoutCookie).toEqual({ sources: [], unsupported: ["XIAOMI-TOKEN-PLAN-CN"] });
    const withCookie = resolveSources({ ...base, integrations: [xiaomi], providers, mimoCookie: "a=1; b=2" });
    expect(withCookie.sources[0]).toMatchObject({ id: "mimo", label: "XIAOMI-TOKEN-PLAN-CN", secret: "a=1; b=2" });
  });
});
