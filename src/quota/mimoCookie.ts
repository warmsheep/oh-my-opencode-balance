import * as defaultFs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { asRecord } from "./net";

/**
 * opencode's config directory, resolved exactly like opencode itself (xdg-basedir, same rule on
 * every platform): `OPENCODE_CONFIG_DIR` > `$XDG_CONFIG_HOME/opencode` > `~/.config/opencode`.
 */
export function opencodeConfigDir(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  const override = env.OPENCODE_CONFIG_DIR?.trim();
  if (override) {
    return override;
  }
  const xdg = env.XDG_CONFIG_HOME?.trim();
  return xdg ? path.join(xdg, "opencode") : path.join(home, ".config", "opencode");
}

const MIMO_COOKIE_NAMES = /^(api-platform_serviceToken|userId|api-platform_ph|api-platform_slh)=/;

/** Extract the cookies MiMo's dashboard needs from a pasted `Cookie:` header; null when a required one is missing. */
export function normalizeMimoCookie(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const parts = raw
    .replace(/^Cookie:\s*/i, "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => MIMO_COOKIE_NAMES.test(part));
  const names = new Set(parts.map((part) => part.split("=")[0]));
  if (!names.has("api-platform_serviceToken") || !names.has("userId")) {
    return null;
  }
  return parts.join("; ");
}

/**
 * MiMo dashboard cookie from `<config>/quota.json` — the file oh-my-dashboard's quota page
 * writes — so the extension and this plugin share one credential. Unreadable → null.
 */
export function readMimoCookie(configDir: string, fsMod: Pick<typeof defaultFs, "readFileSync"> = defaultFs): string | null {
  try {
    const parsed: unknown = JSON.parse(fsMod.readFileSync(path.join(configDir, "quota.json"), "utf8"));
    return normalizeMimoCookie(asRecord(asRecord(parsed).mimo).cookie);
  } catch {
    return null;
  }
}
