/**
 * Maps opencode's connected providers onto quota adapters.
 *
 * The chain mirrors how opencode itself resolves a provider's credential:
 * `ProviderInfo.integrationID` → that integration's `connections` → the referenced
 * `CredentialEntry.value.key` (or the env var of an env connection). Only providers that end
 * up with an adapter AND a secret become panel rows; connected providers without an adapter
 * are reported as unsupported so the panel can say why they are missing.
 */
import type { CredentialEntry, ConnectionInfo, IntegrationInfo, ProviderInfo } from "@opencode/client";
import {
  fetchDeepSeek,
  fetchGlm,
  fetchKimi,
  fetchMinimax,
  fetchMinimaxGlobal,
  fetchMimo,
  fetchOpencodeGo,
} from "./adapters";
import { cleanText, type Net } from "./net";
import type { AdapterResult } from "./types";

export interface Adapter {
  id: string;
  /** opencode integration ids whose credential this adapter can query. */
  integrations: readonly string[];
  /** `secret` is the API key, except for MiMo where it is the dashboard cookie. */
  fetch: (net: Net, secret: string) => Promise<AdapterResult>;
}

/**
 * Vendors with a key-authenticated quota endpoint. ids are opencode v2 integration ids
 * (the legacy `kimi-for-coding` is kept because older credential stores still carry it).
 */
const KEY_ADAPTERS: readonly Adapter[] = [
  { id: "kimi", integrations: ["kimi-code-plan-cn", "kimi-for-coding"], fetch: fetchKimi },
  { id: "glm", integrations: ["zhipuai-coding-plan"], fetch: fetchGlm },
  { id: "deepseek", integrations: ["deepseek"], fetch: fetchDeepSeek },
  { id: "opencode-go", integrations: ["opencode-go", "opencode"], fetch: fetchOpencodeGo },
  // One adapter per platform: the same path, but each plan's key only its own platform accepts.
  { id: "minimax-cn", integrations: ["minimax-cn-coding-plan"], fetch: fetchMinimax },
  { id: "minimax", integrations: ["minimax-coding-plan"], fetch: fetchMinimaxGlobal },
];

/**
 * MiMo has no API-key quota endpoint: it is queried with the dashboard cookie that
 * oh-my-dashboard stores in `<config>/quota.json`, and is shown only when that cookie exists.
 */
const MIMO_ID = "mimo";
const MIMO: Adapter = {
  id: MIMO_ID,
  integrations: ["xiaomi-token-plan-cn", "xiaomi"],
  fetch: fetchMimo,
};

/** Neutral row title for rows shared by differently named providers (matches oh-my-dashboard). */
const ADAPTER_LABELS: Record<string, string> = {
  kimi: "Kimi",
  glm: "GLM",
  deepseek: "DeepSeek",
  "opencode-go": "OpenCode Go",
  "minimax-cn": "MiniMax",
  minimax: "MiniMax",
  [MIMO_ID]: "MiMo",
};

export interface ResolveInput {
  /** `data.location.provider.list()` — the providers opencode currently lists. */
  providers: readonly Pick<ProviderInfo, "id" | "name" | "activation" | "integrationID">[];
  /** `data.location.integration.list()` — which integrations hold a connection. */
  integrations: readonly Pick<IntegrationInfo, "id" | "connections">[];
  /** `client.credential.list()` — the stored credentials. */
  credentials: readonly CredentialEntry[];
  /** Environment for env-type connections; omitted means "no env connections". */
  env?: Readonly<Record<string, string | undefined>>;
  /** Normalized MiMo dashboard cookie from quota.json, or null. */
  mimoCookie: string | null;
}

/** One row to fetch: a credential plus the adapter that knows its quota endpoint. */
export interface Source {
  /** Row identity: the adapter id (rows sharing adapter and secret are merged). */
  id: string;
  label: string;
  /** opencode provider ids this row speaks for — used to spot the provider of the current model. */
  providerIDs: string[];
  fetch: Adapter["fetch"];
  secret: string;
}

export interface Resolved {
  sources: Source[];
  /** Display names of connected providers no adapter can query. */
  unsupported: string[];
}

/** First usable secret among an integration's connections; `needs_auth` and non-key credentials are skipped. */
function connectionSecret(
  connections: readonly ConnectionInfo[],
  credentialByID: ReadonlyMap<string, CredentialEntry>,
  env: Readonly<Record<string, string | undefined>> | undefined,
): string | null {
  for (const connection of connections) {
    // `needs_auth` asks the user to sign in again; such a credential cannot query anything.
    if (connection.status?.status === "needs_auth") {
      continue;
    }
    if (connection.type === "credential") {
      const entry = credentialByID.get(connection.id);
      const value = entry?.value;
      if (entry?.active && value?.type === "key" && value.key.trim() !== "") {
        return value.key.trim();
      }
    } else {
      // Same trimming as stored keys: a stray newline in a dotenv file must not break the header.
      const fromEnv = env?.[connection.name]?.trim();
      if (fromEnv) {
        return fromEnv;
      }
    }
  }
  return null;
}

/** Merge a row into an existing one with the same adapter and secret (e.g. `opencode` + `opencode-go`). */
function pushSource(sources: Source[], source: Source): void {
  const existing = sources.find((row) => row.id === source.id && row.secret === source.secret);
  if (existing === undefined) {
    sources.push(source);
    return;
  }
  existing.providerIDs.push(...source.providerIDs);
  // Two differently named providers share the row: either single name would mislead.
  if (existing.label !== source.label) {
    existing.label = ADAPTER_LABELS[source.id] ?? source.label;
  }
}

/** A provider's display name is server/catalog data: keep it single-line and short. */
const nameOf = (provider: Pick<ProviderInfo, "name">): string => cleanText(provider.name, 60);

export function resolveSources(input: ResolveInput): Resolved {
  const integrationByID = new Map(input.integrations.map((integration) => [integration.id, integration]));
  const credentialByID = new Map(input.credentials.map((credential) => [credential.id, credential]));
  const adapterByIntegration = new Map(
    [MIMO, ...KEY_ADAPTERS].flatMap((adapter) => adapter.integrations.map((id) => [id, adapter] as const)),
  );
  const sources: Source[] = [];
  const unsupported: string[] = [];
  for (const provider of input.providers) {
    if (provider.activation === "disabled") {
      continue;
    }
    const own = provider.integrationID ?? provider.id;
    // A provider may be named like its integration (opencode-go) while declaring another (opencode).
    const adapter = adapterByIntegration.get(own) ?? adapterByIntegration.get(provider.id);
    // Connected = its integration holds a connection, or the user enabled it by hand (local providers).
    const connected = provider.activation === "enabled" || (integrationByID.get(own)?.connections.length ?? 0) > 0;
    if (!connected) {
      continue;
    }
    if (adapter === undefined) {
      unsupported.push(nameOf(provider));
      continue;
    }
    if (adapter.id === MIMO_ID) {
      if (input.mimoCookie) {
        pushSource(sources, {
          id: MIMO_ID,
          label: nameOf(provider),
          providerIDs: [provider.id],
          fetch: MIMO.fetch,
          secret: input.mimoCookie,
        });
      } else {
        unsupported.push(nameOf(provider));
      }
      continue;
    }
    // Integrations to try for a credential, most specific first; the credential may sit under
    // any integration the adapter supports.
    const candidateIDs = [...new Set([provider.id, own, ...adapter.integrations])];
    let secret: string | null = null;
    for (const id of candidateIDs) {
      secret = connectionSecret(integrationByID.get(id)?.connections ?? [], credentialByID, input.env);
      if (secret !== null) {
        break;
      }
    }
    if (secret === null) {
      unsupported.push(nameOf(provider));
      continue;
    }
    pushSource(sources, {
      id: adapter.id,
      label: nameOf(provider),
      providerIDs: [provider.id],
      fetch: adapter.fetch,
      secret,
    });
  }
  return { sources, unsupported };
}
