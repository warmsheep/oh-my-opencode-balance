import type { LocationRef } from "@opencode/client";
import type { Context } from "@opencode/plugin/tui/context";

/** Server events that change which providers are listable or connected. */
const CONNECTION_EVENTS = ["provider.updated", "credential.updated", "credential.switched"] as const;
type ConnectionEvent = { location?: LocationRef };

/**
 * Call `handler` whenever the server announces such a change for the current location, and
 * return the unsubscribe function. The server fills a freshly booted location's provider
 * catalog asynchronously and reports it this way, so an open panel re-reads at once instead
 * of waiting for its next tick.
 */
export function watchConnections(
  data: Pick<Context["data"], "on">,
  currentLocation: () => LocationRef,
  handler: () => void,
): () => void {
  const isHere = (event: ConnectionEvent): boolean => {
    if (event.location === undefined) {
      return true;
    }
    const here = currentLocation();
    return event.location.directory === here.directory && event.location.workspaceID === here.workspaceID;
  };
  const stops = CONNECTION_EVENTS.map((type) =>
    data.on(type, (event) => {
      if (isHere(event)) {
        handler();
      }
    }),
  );
  return () => {
    for (const stop of stops) {
      stop();
    }
  };
}

/** The part of a host location collection this plugin reads: a cached list and a resync. */
export interface Catalog<Value> {
  list(location?: LocationRef): Value[] | undefined;
  sync(location?: LocationRef): Promise<void>;
}

/**
 * Read a location-scoped catalog. `list()` answers undefined until the host has synced the
 * location once, and "undefined" must not read as "nothing is connected": sync once, then
 * take whatever is there.
 */
export async function readCatalog<Value>(catalog: Catalog<Value>, location: LocationRef): Promise<Value[]> {
  const cached = catalog.list(location);
  if (cached !== undefined) {
    return cached;
  }
  await catalog.sync(location);
  return catalog.list(location) ?? [];
}
