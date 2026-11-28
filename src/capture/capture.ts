import type { Platform } from "../firefox/pins.ts";
import { type BrowserConfig, SCRIPT_TIMEOUT_MS, withBrowser } from "../firefox/session.ts";
import type { Capture } from "./model.ts";
import { snapshotWhenStable } from "./snapshot.ts";

// A capture is returned once this many snapshots in a row, this far apart,
// agree. The budget leaves the browser time to report that it ran out.
const SETTLE_INTERVAL_MS = 750;
const SETTLE_REPEATS = 3;
const SETTLE_BUDGET_MS = SCRIPT_TIMEOUT_MS / 2;

/**
 * Starts Firefox in the given state and captures its idle main window once
 * the UI has settled. Fails if the browser is not in the state asked for, or
 * if two elements share a key.
 */
export async function captureWindow(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
): Promise<Capture> {
  const capture = await withBrowser(binary, platform, config, (client) =>
    client.executeScript(snapshotWhenStable, [
      SETTLE_INTERVAL_MS,
      SETTLE_REPEATS,
      SETTLE_BUDGET_MS,
    ]),
  );

  const { state } = capture;
  if (
    state.novaEnabled !== config.nova ||
    state.density !== config.density ||
    state.darkScheme !== (config.scheme === "dark")
  ) {
    const asked = `nova ${config.nova}, density ${config.density}, scheme ${config.scheme}`;
    throw new Error(`Asked for ${asked}; the browser reports ${JSON.stringify(state)}.`);
  }
  const keys = new Set<string>();
  for (const { key } of capture.elements) {
    if (keys.has(key)) throw new Error(`Two captured elements share the key ${key}.`);
    keys.add(key);
  }
  return capture;
}
