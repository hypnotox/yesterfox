import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { MarionetteClient } from "../marionette/client.ts";
import type { Restore } from "../restore/restore.ts";
import { type LeftoverProcess, launchFirefox, type RunningFirefox } from "./launch.ts";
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
// A process that ends this soon after its browser was found to be still
// running was ending, not left over.
const LEFTOVER_GRACE_MS = 5_000;
const LEFTOVER_POLL_MS = 500;

/**
 * What became of one browser started by `withBrowser`, for finding out why
 * browsers stop answering. Times are in milliseconds since it was started.
 */
export interface BrowserRecord {
  /** The state asked for, as in the message of a browser that failed. */
  readonly as: Readonly<Record<string, unknown>>;
  readonly startedAt: string;
  pid?: number | undefined;
  /** When Marionette was listening. */
  launchedMs?: number;
  /** When Marionette sent its greeting. */
  greetedMs?: number;
  /** When Marionette answered the first command, which starts the session. */
  answeredMs?: number;
  /** When what was done with the browser had ended. */
  usedMs?: number;
  /** When the browser had ended, by itself once asked to quit or else killed. */
  quitMs?: number;
  /** Whether it ended by itself within its time once asked to quit. */
  quitByItself?: boolean;
  failure?: string;
  /**
   * Its processes that were still running once it had ended, checked when
   * `allEnded` next ends: that of its own batch, or the next one for a
   * browser started alone. Absent if not checked.
   */
  leftovers?: readonly LeftoverProcess[];
  /** Why its processes could not be checked. */
  leftoverCheckFailed?: string;
  /** The most recent output of the browser. */
  output?: string;
}

// Every browser started by this process, in order. withBrowser is the one
// way a browser is started, so it is the one place that can see them all.
const records: BrowserRecord[] = [];
// Browsers that have ended and whose processes have not been checked yet.
let unchecked: { record: BrowserRecord; firefox: RunningFirefox }[] = [];

/** What became of every browser started so far, in the order they were started. */
export function browsersStarted(): readonly Readonly<BrowserRecord>[] {
  return records;
}

/** Writes what became of every browser started to `file` when the process exits, however it does. */
export function recordBrowsersIn(file: string): void {
  process.once("exit", () => {
    writeFileSync(file, JSON.stringify(records, null, 1));
  });
}

/**
 * Checks that every browser that has ended since the last check left no
 * process running, and records what it finds. Returns a problem for each
 * process left over, and for each browser that could not be checked.
 */
async function checkEndedBrowsers(): Promise<string[]> {
  const ended = unchecked;
  unchecked = [];
  const problems: string[] = [];
  await Promise.all(
    ended.map(async ({ record, firefox }) => {
      try {
        const deadline = Date.now() + LEFTOVER_GRACE_MS;
        let remaining = await firefox.remaining();
        while (remaining.length > 0 && Date.now() < deadline) {
          await delay(LEFTOVER_POLL_MS);
          remaining = await firefox.remaining();
        }
        record.leftovers = remaining;
        for (const { pid, commandLine } of remaining) {
          problems.push(
            `A browser started as ${JSON.stringify(record.as)} left process ${pid} running: ${commandLine}`,
          );
        }
      } catch (error) {
        record.leftoverCheckFailed = error instanceof Error ? error.message : String(error);
        problems.push(
          `Could not check the processes of the browser ${record.pid}: ${record.leftoverCheckFailed}`,
        );
      }
    }),
  );
  return problems;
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
 * browser has quit by then. Then checks that no browser that has ended since
 * the last such check left a process running, and fails if one did, unless
 * something failed before.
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
  const since = () => Date.now() - started;
  const { restore, scene, ...state } = config;
  const record: BrowserRecord = {
    as: { ...state, restore: restore?.marker ?? "none", scene: scene !== undefined },
    startedAt: new Date(started).toISOString(),
  };
  records.push(record);
  let firefox: RunningFirefox;
  try {
    firefox = await launchFirefox({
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
  } catch (error) {
    record.failure = error instanceof Error ? error.message : String(error);
    throw error;
  }
  record.pid = firefox.pid;
  record.launchedMs = since();
  try {
    const client = await MarionetteClient.connect(firefox.marionettePort);
    record.greetedMs = since();
    await client.newSession(SCRIPT_TIMEOUT_MS);
    record.answeredMs = since();
    await client.useChromeContext();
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
    unchecked.push({ record, firefox });
  }
}
