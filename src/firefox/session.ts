import { writeFileSync } from "node:fs";
import { relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MarionetteClient } from "../marionette/client.ts";
import type { Restore } from "../restore/restore.ts";
import {
  launchFirefox,
  leftoverProcesses,
  type ProcessEntry,
  type RunningFirefox,
} from "./launch.ts";
import type { Platform } from "./pins.ts";
import type { Scene } from "./scenes.ts";
import { enableTheme, THEME_TIMEOUT_MS, THEMES, type Theme, themePrefs } from "./themes.ts";

/** The browser state that is measured. */
export interface BrowserConfig {
  readonly nova: boolean;
  readonly density: "normal" | "compact";
  readonly scheme: "light" | "dark";
  /** A restore to install in the profile. */
  readonly restore?: Restore;
  /** What the window shows; the idle window if left out. */
  readonly scene?: Scene;
  /** An installed theme to enable before the scene opens; Firefox's default if left out. */
  readonly theme?: Theme;
}

/** How long one script may run in the browser. */
export const SCRIPT_TIMEOUT_MS = 120_000;

const EXIT_GRACE_MS = 15_000;
// A process that ends this soon after it was found to be still running was
// ending, not left over.
const LEFTOVER_GRACE_MS = 5_000;
const LEFTOVER_POLL_MS = 500;

/**
 * What became of one browser started by `withBrowser`, for finding out why
 * browsers stop answering. Times are in milliseconds since it was started.
 */
export interface BrowserRecord {
  /**
   * The binary, which names its build's folder, and the state asked for, as
   * in the message of a browser that failed.
   */
  readonly as: Readonly<Record<string, unknown>>;
  readonly startedAt: string;
  /** The process started: on Windows the launcher, whose child is the browser. */
  pid?: number | undefined;
  /** When Marionette was listening. */
  launchedMs?: number;
  /** When Marionette sent its greeting. */
  greetedMs?: number;
  /** When Marionette answered the first command, which starts the session. */
  answeredMs?: number;
  /** When the theme asked for showed, if one was. */
  themedMs?: number;
  /** When what was done with the browser had ended. */
  usedMs?: number;
  /** When the browser had ended, by itself once asked to quit or else killed. */
  quitMs?: number;
  /** Whether it ended by itself within its time once asked to quit. */
  quitByItself?: boolean;
  failure?: string;
  /**
   * The processes of its build still running once it and the other browsers
   * checked with it had ended, whichever browser they were left by. Checked
   * when `allEnded` next ends: that of its own batch, or the next one for a
   * browser started alone. Absent if not checked.
   */
  leftovers?: readonly ProcessEntry[];
  /** Why its processes could not be checked. */
  leftoverCheckFailed?: string;
  /** The most recent output of the browser. */
  output?: string;
}

// Every browser started by this process, in order. withBrowser is the one
// way a browser is started, so it is the one place that can see them all.
const records: BrowserRecord[] = [];
// Browsers whose processes have not been checked yet.
let unchecked: { record: BrowserRecord; binary: string; platform: Platform }[] = [];

/** What became of every browser started so far, in the order they were started. */
export function browsersStarted(): readonly Readonly<BrowserRecord>[] {
  return records;
}

/**
 * Writes what became of every browser started to `file` when the process
 * exits, also on a failure or an interrupt.
 */
export function recordBrowsersIn(file: string): void {
  process.once("exit", () => {
    writeFileSync(file, JSON.stringify(records, null, 1));
  });
}

/**
 * Checks that no process of the builds of the browsers started since the last
 * check is still running, now that all of them have ended, and records what
 * it finds. Returns a problem for each process left over, or why the
 * processes could not be checked.
 */
async function checkEndedBrowsers(): Promise<string[]> {
  const ended = unchecked;
  unchecked = [];
  const [first] = ended;
  if (!first) return [];
  const binaries = [...new Set(ended.map(({ binary }) => binary))];
  const browsers = ended.map(({ record }) => record.pid).join(", ");
  try {
    const deadline = Date.now() + LEFTOVER_GRACE_MS;
    let left = await leftoverProcesses(binaries, first.platform);
    while (left.length > 0 && Date.now() < deadline) {
      await delay(LEFTOVER_POLL_MS);
      left = await leftoverProcesses(binaries, first.platform);
    }
    for (const { record } of ended) record.leftovers = left;
    return left.map(
      ({ pid, parentPid, commandLine }) =>
        `Process ${pid}, started by ${parentPid}, was still running once the browsers ${browsers} had ended: ${commandLine}`,
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    for (const { record } of ended) record.leftoverCheckFailed = reason;
    return [`Could not check the processes left by the browsers ${browsers}: ${reason}`];
  }
}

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
/**
 * Features that a target turns on and 161 ships off, held as 161 ships them
 * in every build: measured on, the target would be compared with a Proton
 * that never showed the feature. 161 has rules under each of these prefs, so
 * the restore states them for users who have the feature, unjudged.
 */
export const AS_161_SHIPS = {
  // 164.0a1: the buttons over selected text grow from 34 to 36 pixels.
  "browser.highlightToSearch.featureGate": false,
  // 164.0a1: the search button stays in the address bar, its gap 4 pixels instead of 8.
  "browser.urlbar.unifiedSearchButton.always": false,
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
  ...AS_161_SHIPS,
};

/**
 * Waits for every one of several things done with browsers at once, and
 * fails with the first failure only when all have ended, so that each
 * browser has quit by then. Then checks that no process of the builds of
 * the browsers started since the last such check is still running, and fails
 * if one is, unless something failed before.
 */
export async function allEnded<Results extends readonly unknown[]>(
  started: {
    readonly [Index in keyof Results]: Promise<Results[Index]>;
  },
): Promise<Results> {
  const ended = await Promise.allSettled(started);
  const leftovers = await checkEndedBrowsers();
  const failed = ended.find((each) => each.status === "rejected");
  if (failed) throw failed.reason;
  if (leftovers.length > 0) throw new Error(leftovers.join("\n"));
  return ended.map((each) => (each as PromiseFulfilledResult<unknown>).value) as never;
}

/**
 * Starts Firefox in the given state, enables the theme asked for, brings its
 * window into the scene asked for, runs `use` with a client whose scripts run
 * in the browser UI, and quits Firefox whatever happens.
 */
export async function withBrowser<Result>(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  use: (client: MarionetteClient) => Promise<Result>,
): Promise<Result> {
  const started = Date.now();
  const since = () => Date.now() - started;
  const { restore, scene, ...state } = config;
  const record: BrowserRecord = {
    as: {
      binary: relative(process.cwd(), binary),
      ...state,
      restore: restore?.marker ?? "none",
      scene: scene !== undefined,
    },
    startedAt: new Date(started).toISOString(),
  };
  records.push(record);
  unchecked.push({ record, binary, platform });
  let firefox: RunningFirefox;
  try {
    firefox = await launchFirefox({
      binary,
      platform,
      onStart: (pid) => {
        record.pid = pid;
      },
      env: FIXED_UI_ENV,
      ...(config.restore ? { chromeDir: config.restore.dir } : {}),
      prefs: {
        ...FIXED_UI_PREFS,
        ...config.scene?.prefs,
        ...(config.theme ? themePrefs(config.theme) : {}),
        "browser.nova.enabled": config.nova,
        "browser.uidensity": config.density === "compact" ? 1 : 0,
        "ui.systemUsesDarkTheme": config.scheme === "dark" ? 1 : 0,
      },
    });
  } catch (error) {
    record.failure = error instanceof Error ? error.message : String(error);
    throw error;
  }
  record.launchedMs = since();
  try {
    const client = await MarionetteClient.connect(firefox.marionettePort);
    record.greetedMs = since();
    await client.newSession(SCRIPT_TIMEOUT_MS);
    record.answeredMs = since();
    await client.useChromeContext();
    if (config.theme) {
      await client.executeScript(enableTheme, [THEMES[config.theme], THEME_TIMEOUT_MS]);
      record.themedMs = since();
    }
    if (config.scene) await client.executeScript(config.scene.open, []);
    const result = await use(client);
    record.usedMs = since();
    await client.quit();
    record.quitByItself = await firefox.exited(EXIT_GRACE_MS);
    if (record.quitByItself) record.quitMs = since();
    return result;
  } catch (error) {
    // Of several browsers at once, only the first failure reaches whoever waits.
    const reason = error instanceof Error ? error.message : String(error);
    record.failure = reason;
    console.error(
      `--- Firefox failed as ${JSON.stringify(record.as)} after ${since()} ms: ${reason}; its output ---`,
    );
    console.error(firefox.output());
    throw error;
  } finally {
    await firefox.stop();
    record.quitMs ??= since();
    record.output = firefox.output();
  }
}
