import { launchFirefox } from "../firefox/launch.ts";
import type { Platform } from "../firefox/pins.ts";
import { MarionetteClient } from "../marionette/client.ts";
import { type Capture, snapshotWhenStable } from "./snapshot.ts";

/** The browser state a capture is taken in. */
export interface CaptureConfig {
  readonly nova: boolean;
  readonly density: "normal" | "compact";
  readonly scheme: "light" | "dark";
}

// A capture is returned once this many snapshots in a row, this far apart, agree.
const SETTLE_INTERVAL_MS = 750;
const SETTLE_REPEATS = 3;
const SETTLE_TIMEOUT_MS = 120_000;

// Firefox's built-in onboarding messages change the UI of a fresh profile at
// times that depend on how fast it started, such as a badge on the account
// button about a second in. They are promotion, not design, so keep them out.
const NO_ONBOARDING_MESSAGES = JSON.stringify({
  id: "onboarding",
  type: "local",
  localProvider: "OnboardingMessageProvider",
  enabled: false,
  exclude: [],
});

/**
 * Starts Firefox in the given state, captures its idle main window once the
 * UI has settled, and quits. Fails if the browser is not in the state asked for.
 */
export async function captureWindow(
  binary: string,
  platform: Platform,
  config: CaptureConfig,
): Promise<Capture> {
  const firefox = await launchFirefox({
    binary,
    platform,
    prefs: {
      "browser.nova.enabled": config.nova,
      "browser.uidensity": config.density === "compact" ? 1 : 0,
      "ui.systemUsesDarkTheme": config.scheme === "dark" ? 1 : 0,
      "toolkit.legacyUserProfileCustomizations.stylesheets": true,
      "browser.newtabpage.activity-stream.asrouter.providers.onboarding": NO_ONBOARDING_MESSAGES,
    },
  });
  try {
    const client = await MarionetteClient.connect(firefox.marionettePort);
    await client.newSession();
    await client.useChromeContext();
    const capture = await client.executeScript(
      snapshotWhenStable,
      [SETTLE_INTERVAL_MS, SETTLE_REPEATS],
      SETTLE_TIMEOUT_MS,
    );
    await client.quit();

    const { state } = capture;
    const asked = `nova ${config.nova}, density ${config.density}, scheme ${config.scheme}`;
    if (
      state.novaEnabled !== config.nova ||
      state.density !== config.density ||
      state.darkScheme !== (config.scheme === "dark")
    ) {
      throw new Error(`Asked for ${asked}; the browser reports ${JSON.stringify(state)}.`);
    }
    return capture;
  } catch (error) {
    console.error(`--- Firefox output ---\n${firefox.output()}`);
    throw error;
  } finally {
    await firefox.stop();
  }
}
