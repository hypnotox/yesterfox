import { MarionetteClient } from "../marionette/client.ts";
import type { Restore } from "../restore/restore.ts";
import { launchFirefox } from "./launch.ts";
import type { Platform } from "./pins.ts";
import type { Scene } from "./scenes.ts";

/** The browser state that is measured. */
export interface BrowserConfig {
  readonly nova: boolean;
  readonly density: "normal" | "compact";
  readonly scheme: "light" | "dark";
  /** A restore to install in the profile. */
  readonly restore?: Restore;
  /** What the window shows; the idle window if left out. */
  readonly scene?: Scene;
}

/** How long one script may run in the browser. */
export const SCRIPT_TIMEOUT_MS = 120_000;

const EXIT_GRACE_MS = 15_000;

// Everything that keeps the UI of a given build fixed, so that whatever
// looks at a running browser looks at the same one.
const FIXED_UI_ENV = {
  // Lets release builds use the dummy Remote Settings server that Marionette
  // configures. Otherwise Mozilla can change the UI of a pinned build: 161.0
  // with Nova off fetches a notice bar that moves the content area down.
  MOZ_REMOTE_SETTINGS_DEVTOOLS: "1",
  // Keeps the browser from writing to the user's own crash report directory.
  MOZ_CRASHREPORTER_DISABLE: "1",
};
const FIXED_UI_PREFS = {
  // The pref that users set to make Firefox load userChrome.css.
  "toolkit.legacyUserProfileCustomizations.stylesheets": true,
  // Firefox's built-in onboarding messages change the UI of a fresh profile
  // at times that depend on how fast it started, such as a badge on the
  // account button about a second in. They are promotion, not design.
  "browser.newtabpage.activity-stream.asrouter.providers.onboarding": JSON.stringify({
    id: "onboarding",
    type: "local",
    localProvider: "OnboardingMessageProvider",
    enabled: false,
    exclude: [],
  }),
};

/**
 * Waits for every one of several things done with browsers at once, and
 * fails with the first failure only when all have ended, so that each
 * browser has quit by then.
 */
export async function allEnded<Results extends readonly unknown[]>(
  started: {
    readonly [Index in keyof Results]: Promise<Results[Index]>;
  },
): Promise<Results> {
  const ended = await Promise.allSettled(started);
  const failed = ended.find((each) => each.status === "rejected");
  if (failed) throw failed.reason;
  return ended.map((each) => (each as PromiseFulfilledResult<unknown>).value) as never;
}

/**
 * Starts Firefox in the given state, brings its window into the scene asked
 * for, runs `use` with a client whose scripts run in the browser UI, and
 * quits Firefox whatever happens.
 */
export async function withBrowser<Result>(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  use: (client: MarionetteClient) => Promise<Result>,
): Promise<Result> {
  const started = Date.now();
  const firefox = await launchFirefox({
    binary,
    platform,
    env: FIXED_UI_ENV,
    ...(config.restore ? { chromeDir: config.restore.dir } : {}),
    prefs: {
      ...FIXED_UI_PREFS,
      ...config.scene?.prefs,
      "browser.nova.enabled": config.nova,
      "browser.uidensity": config.density === "compact" ? 1 : 0,
      "ui.systemUsesDarkTheme": config.scheme === "dark" ? 1 : 0,
    },
  });
  try {
    const client = await MarionetteClient.connect(firefox.marionettePort);
    await client.newSession(SCRIPT_TIMEOUT_MS);
    await client.useChromeContext();
    if (config.scene) await client.executeScript(config.scene.open, []);
    const result = await use(client);
    await client.quit();
    await firefox.exited(EXIT_GRACE_MS);
    return result;
  } catch (error) {
    const { restore, scene, ...state } = config;
    const what = { ...state, restore: restore?.marker ?? "none", scene: scene !== undefined };
    // Of several browsers at once, only the first failure reaches whoever waits.
    const reason = error instanceof Error ? error.message : String(error);
    console.error(
      `--- Firefox failed as ${JSON.stringify(what)} after ${Date.now() - started} ms: ${reason}; its output ---`,
    );
    console.error(firefox.output());
    throw error;
  } finally {
    await firefox.stop();
  }
}
