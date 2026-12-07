/**
 * Quota adapters for the vendors oh-my-dashboard's quotaService already knows how to query,
 * ported one-for-one (same endpoints, same response mapping) so both tools report the same
 * numbers — plus MiniMax, which is queried here first. Every adapter throws an `Error` whose
 * message is the user-facing Chinese text; the caller turns that into the row's `error` field.
 */
import {
  asRecord,
  clampPercent,
  cleanText,
  httpError,
  percent,
  readJsonBody,
  toFiniteNumber,
  toIsoOrNull,
  type Net,
} from "./net";
import type { AdapterResult, QuotaWindow, WindowKind } from "./types";

const KIMI_USAGE_URL = "https://api.kimi.com/coding/v1/usages";
const GLM_QUOTA_URL = "https://open.bigmodel.cn/api/monitor/usage/quota/limit";
const MIMO_API_BASE = "https://platform.xiaomimimo.com/api/v1";
const DEEPSEEK_BALANCE_URL = "https://api.deepseek.com/user/balance";
const OPENCODE_GO_USAGE_URL = "https://opencode.ai/zen/go/v1/usage";
const MINIMAX_QUOTA_URL = "https://www.minimaxi.com/v1/token_plan/remains";
/** The same endpoint on MiniMax's international platform, where the global plan's keys live. */
const MINIMAX_GLOBAL_QUOTA_URL = "https://www.minimax.io/v1/token_plan/remains";

/** One GET → JSON with the per-request timeout; non-2xx and broken bodies throw friendly messages. */
async function getJson(net: Net, url: string, headers: Record<string, string>): Promise<unknown> {
  const res = await net.fetch(url, { headers, signal: AbortSignal.timeout(net.timeoutMs) });
  if (!res.ok) {
    throw httpError(res.status);
  }
  return readJsonBody(res);
}

// ---------------------------------------------------------------------------
// Kimi For Coding — GET /coding/v1/usages: weekly usage block, limits[] windows, membership totalQuota.
// ---------------------------------------------------------------------------

const KIMI_PLAN_LEVELS: Record<string, string> = {
  LEVEL_BASIC: "Moderato",
  LEVEL_INTERMEDIATE: "Allegretto",
  LEVEL_ADVANCED: "Allegro",
  LEVEL_STANDARD: "Vivace",
};

function kimiWindowKind(timeUnit: unknown, duration: number | null): WindowKind | null {
  if (typeof timeUnit !== "string") {
    return null;
  }
  if (timeUnit === "TIME_UNIT_MINUTE" && duration === 300) {
    return "5h";
  }
  if (timeUnit === "TIME_UNIT_HOUR" && duration === 5) {
    return "5h";
  }
  if (timeUnit === "TIME_UNIT_DAY" && duration === 7) {
    return "weekly";
  }
  if (timeUnit === "TIME_UNIT_WEEK" && duration === 1) {
    return "weekly";
  }
  if (timeUnit === "TIME_UNIT_DAY" && duration === 30) {
    return "monthly";
  }
  if (timeUnit === "TIME_UNIT_MONTH" && duration === 1) {
    return "monthly";
  }
  return null;
}

export async function fetchKimi(net: Net, apiKey: string): Promise<AdapterResult> {
  const data = asRecord(
    await getJson(net, KIMI_USAGE_URL, { "x-api-key": apiKey, "Content-Type": "application/json" }),
  );
  const usage = asRecord(data.usage);
  const windows: QuotaWindow[] = [];
  const seenKinds = new Set<WindowKind>();

  // `usage` is the weekly window.
  const weeklyLimit = toFiniteNumber(usage.limit);
  if (weeklyLimit !== null) {
    const weeklyRemaining = toFiniteNumber(usage.remaining);
    const weeklyUsed = toFiniteNumber(usage.used);
    // percent() returns null for limit<=0; deriving from it must stay null then (never 100 - null).
    const derived = percent(weeklyRemaining, weeklyLimit);
    seenKinds.add("weekly");
    windows.push({
      kind: "weekly",
      usedPercent:
        percent(weeklyUsed, weeklyLimit) ??
        (weeklyRemaining !== null && derived !== null ? clampPercent(100 - derived) : null),
      remainingPercent: derived,
      used: weeklyUsed,
      limit: weeklyLimit,
      remaining: weeklyRemaining,
      resetAt: toIsoOrNull(usage.resetTime),
    });
  }

  const limits = Array.isArray(data.limits) ? data.limits : [];
  for (const item of limits) {
    const window = asRecord(asRecord(item).window);
    const kind = kimiWindowKind(window.timeUnit, toFiniteNumber(window.duration));
    if (kind === null || seenKinds.has(kind)) {
      continue;
    }
    const detail = asRecord(asRecord(item).detail);
    const limit = toFiniteNumber(detail.limit);
    const remaining = toFiniteNumber(detail.remaining);
    const used = toFiniteNumber(detail.used) ?? (limit !== null && remaining !== null ? limit - remaining : null);
    if (limit === null) {
      continue;
    }
    seenKinds.add(kind);
    windows.push({
      kind,
      usedPercent: percent(used, limit),
      remainingPercent: percent(remaining, limit),
      used,
      limit,
      remaining,
      resetAt: toIsoOrNull(detail.resetTime),
    });
  }

  // Membership monthly quota (shared with web/app); present only on some plans.
  const totalQuota = asRecord(data.totalQuota);
  const monthlyLimit = toFiniteNumber(totalQuota.limit);
  if (monthlyLimit !== null && monthlyLimit > 0 && !seenKinds.has("monthly")) {
    const monthlyRemaining = toFiniteNumber(totalQuota.remaining);
    const monthlyUsed =
      toFiniteNumber(totalQuota.used) ?? (monthlyRemaining !== null ? monthlyLimit - monthlyRemaining : null);
    windows.push({
      kind: "monthly",
      usedPercent: percent(monthlyUsed, monthlyLimit),
      remainingPercent: percent(monthlyRemaining, monthlyLimit),
      used: monthlyUsed,
      limit: monthlyLimit,
      remaining: monthlyRemaining,
      resetAt: toIsoOrNull(totalQuota.resetTime),
    });
  }

  const level = asRecord(asRecord(asRecord(data.user).membership)).level;
  const plan =
    typeof level === "string" ? cleanText(KIMI_PLAN_LEVELS[level] ?? level.replace(/^LEVEL_/, "").toLowerCase(), 40) : null;
  return { plan, windows, balance: null };
}

// ---------------------------------------------------------------------------
// GLM Coding Plan — GET /api/monitor/usage/quota/limit: TOKENS_LIMIT rows with a used percentage.
// ---------------------------------------------------------------------------

/** GLM limit `unit` enum: 1=day 3=hour 5=minute 6=week (0=unknown), per open.bigmodel.cn's quota API. */
const GLM_UNIT_DAYS = 1;
const GLM_UNIT_HOURS = 3;
const GLM_UNIT_WEEKS = 6;

function glmWindowKind(unit: number | null, count: number | null): WindowKind | null {
  if (unit === GLM_UNIT_HOURS && count === 5) {
    return "5h";
  }
  if (unit === GLM_UNIT_WEEKS) {
    return "weekly";
  }
  if (unit === GLM_UNIT_DAYS && count === 7) {
    return "weekly";
  }
  if (unit === GLM_UNIT_DAYS && count !== null && count >= 28 && count <= 31) {
    return "monthly";
  }
  return null;
}

export async function fetchGlm(net: Net, apiKey: string): Promise<AdapterResult> {
  const payload = asRecord(
    await getJson(net, GLM_QUOTA_URL, { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }),
  );
  if (payload.success === false || (typeof payload.code === "number" && payload.code !== 200)) {
    const detail = typeof payload.msg === "string" ? cleanText(payload.msg) : cleanText(`code ${String(payload.code)}`);
    throw new Error(`接口错误：${detail}`);
  }
  const data = asRecord(payload.data);
  const limits = Array.isArray(data.limits) ? data.limits : [];
  const windows: QuotaWindow[] = [];
  const seenKinds = new Set<WindowKind>();
  for (const limit of limits) {
    const row = asRecord(limit);
    if (row.type !== "TOKENS_LIMIT") {
      continue;
    }
    const usedPercent = toFiniteNumber(row.percentage);
    const kind = glmWindowKind(toFiniteNumber(row.unit), toFiniteNumber(row.number));
    if (kind === null || usedPercent === null || seenKinds.has(kind)) {
      continue;
    }
    seenKinds.add(kind);
    windows.push({
      kind,
      usedPercent: clampPercent(usedPercent),
      remainingPercent: clampPercent(100 - usedPercent),
      used: null,
      limit: null,
      remaining: null,
      resetAt: toIsoOrNull(row.nextResetTime),
    });
  }
  const plan = typeof data.level === "string" ? cleanText(data.level, 40) : null;
  return { plan, windows, balance: null };
}

// ---------------------------------------------------------------------------
// MiniMax Coding Plan — GET /v1/token_plan/remains: remaining percentages for the 5-hour and
// weekly window, sent in an HTTP-200 body whose `base_resp` says whether the call succeeded.
// ---------------------------------------------------------------------------

async function fetchMinimaxAt(net: Net, apiKey: string, url: string): Promise<AdapterResult> {
  const payload = asRecord(
    await getJson(net, url, { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }),
  );
  // Only status 0 is success: a key without a subscription answers HTTP 200 with 2062.
  const base = asRecord(payload.base_resp);
  const code = toFiniteNumber(base.status_code);
  if (code !== null && code !== 0) {
    const detail = typeof base.status_msg === "string" ? cleanText(base.status_msg) : "";
    throw new Error(`接口错误：${detail || `status ${code}`}`);
  }
  const remains = Array.isArray(payload.model_remains) ? payload.model_remains.map(asRecord) : [];
  // Coding usage is the `general` category; the others (video…) keep a quota of their own.
  const general = remains.find((item) => item.model_name === "general") ?? remains[0];
  const windows: QuotaWindow[] = [];
  for (const [kind, percentField, endField] of [
    ["5h", "current_interval_remaining_percent", "end_time"],
    ["weekly", "current_weekly_remaining_percent", "weekly_end_time"],
  ] as const) {
    const remainingPercent = toFiniteNumber(general?.[percentField]);
    if (remainingPercent === null) {
      continue;
    }
    windows.push({
      kind,
      usedPercent: clampPercent(100 - remainingPercent),
      remainingPercent: clampPercent(remainingPercent),
      used: null,
      limit: null,
      remaining: null,
      resetAt: toIsoOrNull(general?.[endField]),
    });
  }
  return { plan: null, windows, balance: null };
}

/** The plan on MiniMax's CN platform (opencode integration `minimax-cn-coding-plan`). */
export const fetchMinimax = (net: Net, apiKey: string): Promise<AdapterResult> =>
  fetchMinimaxAt(net, apiKey, MINIMAX_QUOTA_URL);

/** The plan on MiniMax's international platform (opencode integration `minimax-coding-plan`). */
export const fetchMinimaxGlobal = (net: Net, apiKey: string): Promise<AdapterResult> =>
  fetchMinimaxAt(net, apiKey, MINIMAX_GLOBAL_QUOTA_URL);

// ---------------------------------------------------------------------------
// DeepSeek — pay-as-you-go: the only programmatic source is GET /user/balance.
// ---------------------------------------------------------------------------

export async function fetchDeepSeek(net: Net, apiKey: string): Promise<AdapterResult> {
  const data = asRecord(
    await getJson(net, DEEPSEEK_BALANCE_URL, { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }),
  );
  // balance_infos carries one entry per currency; CNY wins when present, otherwise the first entry.
  const infos = Array.isArray(data.balance_infos) ? data.balance_infos.map(asRecord) : [];
  const pick = infos.find((info) => info.currency === "CNY") ?? infos[0];
  const total = toFiniteNumber(pick?.total_balance);
  const currency = typeof pick?.currency === "string" ? pick.currency : null;
  if (pick === undefined || total === null || currency === null) {
    throw new Error("接口未返回可解析的余额数据");
  }
  return { plan: null, windows: [], balance: { total, currency } };
}

// ---------------------------------------------------------------------------
// OpenCode Go — GET /zen/go/v1/usage: one used-percent meter per rolling-5h / weekly / monthly window.
// ---------------------------------------------------------------------------

/** OpenCode Go allowance meters as `GET /zen/go/v1/usage` returns them (`usage.<key>.percent` = used share). */
const OPENCODE_GO_METERS: readonly { key: string; kind: WindowKind }[] = [
  { key: "rolling", kind: "5h" },
  { key: "weekly", kind: "weekly" },
  { key: "monthly", kind: "monthly" },
];

export async function fetchOpencodeGo(net: Net, apiKey: string): Promise<AdapterResult> {
  const res = await net.fetch(OPENCODE_GO_USAGE_URL, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(net.timeoutMs),
  });
  // 403 = a pay-as-you-go workspace without a Go subscription: a credential with nothing to
  // report, not a failure. (Pay-as-you-go credit lives in the Console browser session.)
  if (res.status === 403) {
    return { plan: null, windows: [], balance: null };
  }
  if (!res.ok) {
    throw httpError(res.status);
  }
  const usage = asRecord(asRecord(await readJsonBody(res)).usage);
  const windows: QuotaWindow[] = [];
  for (const { key, kind } of OPENCODE_GO_METERS) {
    const meter = asRecord(usage[key]);
    const usedPercent = toFiniteNumber(meter.percent);
    if (usedPercent === null) {
      continue;
    }
    windows.push({
      kind,
      usedPercent: clampPercent(usedPercent),
      remainingPercent: clampPercent(100 - usedPercent),
      used: null,
      limit: null,
      remaining: null,
      resetAt: toIsoOrNull(meter.resetsAt),
    });
  }
  return { plan: null, windows, balance: null };
}

// ---------------------------------------------------------------------------
// MiMo — dashboard cookie (no API-key quota endpoint exists): balance + monthly token plan usage.
// ---------------------------------------------------------------------------

const MIMO_HEADERS: Record<string, string> = {
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  Origin: "https://platform.xiaomimimo.com",
  Referer: "https://platform.xiaomimimo.com/",
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
};

/** Dashboard cookie as oh-my-dashboard normalizes it (see `normalizeMimoCookie`). */
export async function fetchMimo(net: Net, cookie: string): Promise<AdapterResult> {
  const get = async (suffix: string): Promise<unknown> => {
    const res = await net.fetch(`${MIMO_API_BASE}${suffix}`, {
      headers: { ...MIMO_HEADERS, Cookie: cookie },
      signal: AbortSignal.timeout(net.timeoutMs),
    });
    if (!res.ok) {
      const cookieHint = res.status === 401 || res.status === 403 ? "（Cookie 可能已过期）" : "";
      throw new Error(`接口返回 HTTP ${res.status}${cookieHint}`);
    }
    return readJsonBody(res);
  };
  const balance = asRecord(await get("/balance"));
  // Plan detail/usage are optional: a failure there leaves balance-only data.
  const detail = asRecord(await get("/tokenPlan/detail").catch(() => ({})));
  const usage = asRecord(await get("/tokenPlan/usage").catch(() => ({})));
  // A missing `code` field means success (gateways may strip the envelope); only an explicit
  // non-zero code is a business failure.
  const code = toFiniteNumber(balance.code);
  if (code !== null && code !== 0) {
    const cookieHint = code === 401 || code === 403 ? "（Cookie 可能已过期）" : "";
    throw new Error(`接口返回 code ${code}${cookieHint}`);
  }
  const balanceData = asRecord(balance.data);
  const total = toFiniteNumber(balanceData.balance);
  const currency = typeof balanceData.currency === "string" ? balanceData.currency : null;

  const detailData = asRecord(detail.data);
  const monthUsage = asRecord(asRecord(asRecord(usage.data).monthUsage));
  const items = Array.isArray(monthUsage.items) ? monthUsage.items : [];
  const item = asRecord(items[0]);
  const used = toFiniteNumber(item.used);
  const limit = toFiniteNumber(item.limit);
  const usedPercent = toFiniteNumber(item.percent) ?? percent(used, limit);
  const windows: QuotaWindow[] = [];
  if (usedPercent !== null) {
    windows.push({
      kind: "monthly",
      usedPercent: clampPercent(usedPercent),
      remainingPercent: clampPercent(100 - usedPercent),
      used,
      limit,
      remaining: used !== null && limit !== null ? limit - used : null,
      resetAt: typeof detailData.currentPeriodEnd === "string" ? toIsoOrNull(detailData.currentPeriodEnd) : null,
    });
  }
  return {
    plan: typeof detailData.planCode === "string" ? cleanText(detailData.planCode, 40) : null,
    windows,
    balance: total !== null && currency !== null ? { total, currency } : null,
  };
}
