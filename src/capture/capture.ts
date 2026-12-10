import { writeFile } from "node:fs/promises";
import type { Platform } from "../firefox/pins.ts";
import { type BrowserConfig, SCRIPT_TIMEOUT_MS, withBrowser } from "../firefox/session.ts";
import { themeIdOf } from "../firefox/themes.ts";
import type { MarionetteClient } from "../marionette/client.ts";
import { expectedMarkers, MARKER_NAMES } from "../restore/restore.ts";
import type { Capture } from "./model.ts";
import { snapshotWhenStable } from "./snapshot.ts";

// A capture is returned once this many snapshots in a row, this far apart,
// agree. Four browsers at once can take many seconds for one snapshot on a slow
// hosted machine. The budget leaves time to report that it ran out.
const SETTLE_INTERVAL_MS = 750;
const SETTLE_REPEATS = 3;
const SETTLE_BUDGET_MS = (SCRIPT_TIMEOUT_MS * 3) / 4;

/** Asks the browser of a capture more, once its window has settled and any picture is taken. */
export type AfterCapture<T> = (client: MarionetteClient) => Promise<T>;

/**
 * Starts Firefox in the given state and captures its main window, in the
 * scene asked for, once the UI has settled. Fails if the browser is not in
 * the state asked for (`checkState`), or if two elements share a key.
 * `alsoRecord` names custom properties to record along with the standard
 * ones, and `mark` is a selector for elements to mark, with everything
 * inside them. `screenshot` names a PNG file to write a picture of the
 * window to, taken once the window has settled, for a person to look at.
 * `after` asks the same browser more before it quits, and what it gives is
 * returned as the capture's `after`.
 */
export async function captureWindow(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  alsoRecord?: readonly string[],
  mark?: string,
  extras?: { readonly screenshot?: string },
): Promise<Capture>;
export async function captureWindow<T>(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  alsoRecord: readonly string[],
  mark: string,
  extras: { readonly screenshot?: string; readonly after: AfterCapture<T> },
): Promise<Capture & { readonly after: T }>;
export async function captureWindow<T>(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  alsoRecord: readonly string[] = [],
  mark = "",
  { screenshot, after }: { readonly screenshot?: string; readonly after?: AfterCapture<T> } = {},
): Promise<Capture & { readonly after?: T }> {
  const { capture, picture, asked } = await withBrowser(
    binary,
    platform,
    config,
    async (client) => {
      const capture = await client.executeScript(snapshotWhenStable, [
        SETTLE_INTERVAL_MS,
        SETTLE_REPEATS,
        SETTLE_BUDGET_MS,
        [...MARKER_NAMES],
        [...alsoRecord],
        mark,
      ]);
      const picture = screenshot === undefined ? undefined : await takeScreenshot(client);
      return { capture, picture, asked: after ? { value: await after(client) } : undefined };
    },
  );

  checkState(config, capture.state);
  if (screenshot !== undefined && picture) await writeFile(screenshot, picture);
  const keys = new Set<string>();
  for (const { key } of capture.elements) {
    if (keys.has(key)) throw new Error(`Two captured elements share the key ${key}.`);
    keys.add(key);
  }
  return asked ? { ...capture, after: asked.value } : capture;
}

/** A picture of the whole window as drawn, in the chrome context. */
async function takeScreenshot(client: MarionetteClient): Promise<Buffer> {
  const reply = (await client.send("WebDriver:TakeScreenshot", {
    full: false,
    hash: false,
    scroll: false,
  })) as { value: string };
  return Buffer.from(reply.value, "base64");
}

/**
 * Throws unless the state a browser reports is the one asked for, which
 * includes having loaded the restore asked for and no other, so every
 * marker it sets and none else (`expectedMarkers`), and showing the theme
 * asked for and no other.
 */
export function checkState(config: BrowserConfig, state: Capture["state"]): void {
  const markers = expectedMarkers(config.restore);
  const names = new Set([...MARKER_NAMES, ...Object.keys(markers)]);
  if (
    state.novaEnabled === config.nova &&
    state.density === config.density &&
    state.darkScheme === (config.scheme === "dark") &&
    [...names].every((name) => state.markers[name] === (markers[name] ?? "")) &&
    state.theme === themeIdOf(config.theme)
  ) {
    return;
  }
  const restore = config.restore
    ? `restore ${Object.entries(markers)
        .map(([name, value]) => `${name} ${value}`)
        .join(", ")}`
    : "no restore";
  const theme = config.theme ? `theme ${config.theme}` : "no theme";
  const asked = `nova ${config.nova}, density ${config.density}, scheme ${config.scheme}, ${restore}, ${theme}`;
  throw new Error(`Asked for ${asked}; the browser reports ${JSON.stringify(state)}.`);
}
