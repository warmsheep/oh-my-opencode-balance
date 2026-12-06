import type { LocationRef } from "@opencode/client";
import type { Context } from "@opencode/plugin/tui/context";
import { describe, expect, test } from "bun:test";

import { readCatalog, watchConnections } from "./catalog";

const here = { directory: "/work", workspaceID: "w" } satisfies LocationRef;

describe("readCatalog", () => {
  test("returns the cached list without syncing", async () => {
    let syncs = 0;
    const catalog = { list: () => ["a"], sync: async () => void (syncs += 1) };
    expect(await readCatalog(catalog, here)).toEqual(["a"]);
    expect(syncs).toBe(0);
  });

  test("syncs once when the host has nothing cached yet, wherever that sync was asked for", async () => {
    const syncedAt: unknown[] = [];
    let cached: string[] | undefined;
    const catalog = {
      list: () => cached,
      sync: async (location?: LocationRef) => {
        syncedAt.push(location);
        cached = ["a", "b"];
      },
    };
    expect(await readCatalog(catalog, here)).toEqual(["a", "b"]);
    expect(syncedAt).toEqual([here]);
  });

  test("a sync that still yields nothing means an empty catalog", async () => {
    const catalog = { list: () => undefined, sync: async () => {} };
    expect(await readCatalog<string>(catalog, here)).toEqual([]);
  });

  test("a failing sync propagates instead of pretending nothing is connected", async () => {
    const catalog = { list: () => undefined, sync: async () => { throw new Error("offline"); } };
    await expect(readCatalog<string>(catalog, here)).rejects.toThrow("offline");
  });
});

type Event = { location?: LocationRef };

/** A `data.on` recorder: handlers by event type, each with a working unsubscribe. */
function fakeData() {
  const handlers = new Map<string, Array<(event: Event) => void>>();
  const data = {
    on: (type: string, handler: (event: Event) => void) => {
      const list = handlers.get(type) ?? [];
      list.push(handler);
      handlers.set(type, list);
      return () => void list.splice(list.indexOf(handler), 1);
    },
  };
  return { data: data as unknown as Pick<Context["data"], "on">, handlers };
}

describe("watchConnections", () => {
  const elsewhere = { directory: "/elsewhere" } satisfies LocationRef;

  test("subscribes to provider and credential announcements and fires for this location", () => {
    const { data, handlers } = fakeData();
    let fired = 0;
    const stop = watchConnections(data, () => here, () => void (fired += 1));
    expect([...handlers.keys()].sort()).toEqual(["credential.switched", "credential.updated", "provider.updated"]);

    for (const [type, list] of handlers) {
      list[0]?.({ location: here });
      list[0]?.({ location: { directory: "/work", workspaceID: "other" } });
      list[0]?.({ location: elsewhere });
      list[0]?.({});
      expect(fired, type).toBe(2);
      fired = 0;
    }

    // The current location is read when the event arrives, not when subscribing.
    handlers.get("provider.updated")?.[0]?.({ location: elsewhere });
    expect(fired).toBe(0);
    stop();
    expect([...handlers.values()].every((list) => list.length === 0)).toBe(true);
  });

  test("follows location switches between events", () => {
    const { data, handlers } = fakeData();
    let current: LocationRef = here;
    let fired = 0;
    watchConnections(data, () => current, () => void (fired += 1));
    const announce = handlers.get("credential.updated")?.[0];
    announce?.({ location: elsewhere });
    expect(fired).toBe(0);
    current = elsewhere;
    announce?.({ location: elsewhere });
    expect(fired).toBe(1);
  });
});
