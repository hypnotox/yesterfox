import { writeFile } from "node:fs/promises";
import type { Platform } from "../firefox/pins.ts";
import { type BrowserConfig, SCRIPT_TIMEOUT_MS, withBrowser } from "../firefox/session.ts";
import { themeIdOf } from "../firefox/themes.ts";
import { MARKER_PROPERTY } from "../restore/restore.ts";
import type { Capture } from "./model.ts";
import { snapshotWhenStable } from "./snapshot.ts";

// A capture is returned once this many snapshots in a row, this far apart,
// agree. Four browsers at once can take many seconds for one snapshot on a slow
// hosted machine. The budget leaves time to report that it ran out.
const SETTLE_INTERVAL_MS = 750;
const SETTLE_REPEATS = 3;
const SETTLE_BUDGET_MS = (SCRIPT_TIMEOUT_MS * 3) / 4;

/**
 * Starts Firefox in the given state and captures its main window, in the
 * scene asked for, once the UI has settled. Fails if the browser is not in
 * the state asked for (`checkState`), or if two
 * elements share a key. `alsoRecord` names custom properties to record along
 * with the standard ones, and `mark` is a selector for elements to mark,
 * with everything inside them. `recordDeclared` also records what the rules
 * that apply to each element declare (`declared`), for `novaDeclared`.
 * `screenshot` names a PNG file to write a picture of the window to, taken
 * once the window has settled, for a person to look at.
 */
export async function captureWindow(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  alsoRecord: readonly string[] = [],
  mark = "",
  {
    recordDeclared = false,
    screenshot,
  }: { readonly recordDeclared?: boolean; readonly screenshot?: string } = {},
): Promise<Capture> {
  const { capture, picture } = await withBrowser(binary, platform, config, async (client) => {
    const capture = await client.executeScript(snapshotWhenStable, [
      SETTLE_INTERVAL_MS,
      SETTLE_REPEATS,
      SETTLE_BUDGET_MS,
      MARKER_PROPERTY,
      [...alsoRecord],
      mark,
      recordDeclared,
    ]);
    if (screenshot === undefined) return { capture };
    // In the chrome context, a picture of the whole window as drawn.
    const reply = (await client.send("WebDriver:TakeScreenshot", {
      full: false,
      hash: false,
      scroll: false,
    })) as { value: string };
    return { capture, picture: Buffer.from(reply.value, "base64") };
  });

  checkState(config, capture.state);
  if (screenshot !== undefined && picture) await writeFile(screenshot, picture);
  const keys = new Set<string>();
  for (const { key } of capture.elements) {
    if (keys.has(key)) throw new Error(`Two captured elements share the key ${key}.`);
    keys.add(key);
  }
  return capture;
}

/**
 * Throws unless the state a browser reports is the one asked for, which
 * includes having loaded the restore asked for and no other, and showing the
 * theme asked for and no other.
 */
export function checkState(config: BrowserConfig, state: Capture["state"]): void {
  if (
    state.novaEnabled === config.nova &&
    state.density === config.density &&
    state.darkScheme === (config.scheme === "dark") &&
    state.restoreMarker === (config.restore?.marker ?? "") &&
    state.theme === themeIdOf(config.theme)
  ) {
    return;
  }
  const restore = config.restore ? `restore ${config.restore.marker}` : "no restore";
  const theme = config.theme ? `theme ${config.theme}` : "no theme";
  const asked = `nova ${config.nova}, density ${config.density}, scheme ${config.scheme}, ${restore}, ${theme}`;
  throw new Error(`Asked for ${asked}; the browser reports ${JSON.stringify(state)}.`);
}
