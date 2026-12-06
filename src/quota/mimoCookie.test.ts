import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, describe, expect, test } from "bun:test";

import { normalizeMimoCookie, opencodeConfigDir, readMimoCookie } from "./mimoCookie";

const sandboxes: string[] = [];
afterEach(() => {
  for (const dir of sandboxes.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function sandbox(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omo-balance-"));
  sandboxes.push(dir);
  return dir;
}

describe("normalizeMimoCookie", () => {
  test("keeps only the dashboard cookies, tolerates a Cookie: prefix, and joins them with '; '", () => {
    expect(
      normalizeMimoCookie(
        "Cookie: userId=42; api-platform_serviceToken=abc; _ga=1; api-platform_ph=x; api-platform_slh=y",
      ),
    ).toBe("userId=42; api-platform_serviceToken=abc; api-platform_ph=x; api-platform_slh=y");
  });

  test("null without serviceToken or userId, or for non-strings", () => {
    expect(normalizeMimoCookie("userId=42; _ga=1")).toBeNull();
    expect(normalizeMimoCookie("api-platform_serviceToken=abc")).toBeNull();
    expect(normalizeMimoCookie(42)).toBeNull();
    expect(normalizeMimoCookie(undefined)).toBeNull();
  });
});

describe("opencodeConfigDir", () => {
  test("OPENCODE_CONFIG_DIR wins, then $XDG_CONFIG_HOME/opencode, then ~/.config/opencode", () => {
    expect(opencodeConfigDir({ OPENCODE_CONFIG_DIR: " /custom ", XDG_CONFIG_HOME: "/xdg" }, "/home")).toBe("/custom");
    expect(opencodeConfigDir({ OPENCODE_CONFIG_DIR: "  ", XDG_CONFIG_HOME: "/xdg" }, "/home")).toBe("/xdg/opencode");
    expect(opencodeConfigDir({ XDG_CONFIG_HOME: "  " }, "/home")).toBe(path.join("/home", ".config", "opencode"));
  });
});

describe("readMimoCookie", () => {
  test("reads the cookie oh-my-dashboard wrote into <config>/quota.json", () => {
    const dir = sandbox();
    fs.writeFileSync(path.join(dir, "quota.json"), JSON.stringify({ mimo: { cookie: "userId=1; api-platform_serviceToken=t" }, statusBar: { mimo: false } }));
    expect(readMimoCookie(dir)).toBe("userId=1; api-platform_serviceToken=t");
  });

  test("a missing, corrupt or cookie-less file means no cookie", () => {
    const dir = sandbox();
    expect(readMimoCookie(dir)).toBeNull();
    fs.writeFileSync(path.join(dir, "quota.json"), "{not json");
    expect(readMimoCookie(dir)).toBeNull();
    fs.writeFileSync(path.join(dir, "quota.json"), JSON.stringify({ statusBar: { mimo: true } }));
    expect(readMimoCookie(dir)).toBeNull();
  });

  test("an injected fs that throws degrades to null", () => {
    expect(readMimoCookie("/config", { readFileSync: () => { throw new Error("EACCES"); } })).toBeNull();
  });
});
