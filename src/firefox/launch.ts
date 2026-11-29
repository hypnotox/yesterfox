import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Platform } from "./pins.ts";

export type PrefValue = boolean | number | string;

export interface LaunchOptions {
  readonly binary: string;
  readonly platform: Platform;
  readonly prefs: Readonly<Record<string, PrefValue>>;
  /** Extra environment variables for the browser process. */
  readonly env?: Readonly<Record<string, string>>;
  /** A folder to copy into the profile as its `chrome` folder. */
  readonly chromeDir?: string;
  readonly startupTimeoutMs?: number;
}

export interface RunningFirefox {
  readonly marionettePort: number;
  /** The most recent stdout and stderr of the browser, for diagnostics. */
  output(): string;
  /** Resolves to whether the browser has exited, waiting up to `timeoutMs` for it. */
  exited(timeoutMs: number): Promise<boolean>;
  /** Kills the browser if it is still running and removes its profile. */
  stop(): Promise<void>;
}

// What automation itself needs. What keeps the measured UI fixed is the
// concern of the caller.
const AUTOMATION_ENV = {
  MOZ_HEADLESS: "1",
  MOZ_HEADLESS_WIDTH: "1280",
  MOZ_HEADLESS_HEIGHT: "800",
  // Without this, switching Marionette to chrome context is refused.
  MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
};

const PLATFORM_ARGS: Readonly<Record<Platform, readonly string[]>> = {
  linux: [],
  // Keeps the launcher process alive as the parent of the real browser process.
  win32: ["--wait-for-browser"],
  darwin: ["-foreground"],
};

const OUTPUT_TAIL = 4000;
const KILL_WAIT_MS = 15_000;

interface Instance {
  readonly child: ChildProcess;
  readonly profile: string;
  readonly platform: Platform;
}

// Browsers started by this process, so that none outlives it when it is
// interrupted or terminated, or ends while another browser is still open,
// as happens when one of several at once fails.
const running = new Set<Instance>();
let signalsHandled = false;

function handleSignals(): void {
  if (signalsHandled) return;
  signalsHandled = true;
  const endAll = () => {
    for (const instance of running) {
      killNow(instance);
      removeProfile(instance.profile);
    }
    running.clear();
  };
  process.once("exit", endAll);
  for (const [signal, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ] as const) {
    process.once(signal, () => {
      endAll();
      process.exit(code);
    });
  }
}

/**
 * Starts headless Firefox on a fresh temporary profile with Marionette
 * listening on a port of its own choosing, and resolves once that port is known.
 */
export async function launchFirefox(options: LaunchOptions): Promise<RunningFirefox> {
  handleSignals();
  const profile = await mkdtemp(join(tmpdir(), "yesterfox-profile-"));
  const prefs = { ...options.prefs, "marionette.port": 0 };
  const userJs = Object.entries(prefs)
    .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
    .join("");
  await writeFile(join(profile, "user.js"), userJs);
  if (options.chromeDir) await cp(options.chromeDir, join(profile, "chrome"), { recursive: true });

  const child = spawn(
    options.binary,
    ["--marionette", "--no-remote", "--profile", profile, ...PLATFORM_ARGS[options.platform]],
    {
      env: { ...process.env, ...AUTOMATION_ENV, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const instance: Instance = { child, profile, platform: options.platform };
  running.add(instance);

  let output = "";
  const keep = (chunk: Buffer) => {
    output = (output + chunk.toString("utf8")).slice(-OUTPUT_TAIL);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);

  const stop = async () => {
    if (!hasExited(child)) {
      killNow(instance);
      await exitedWithin(child, KILL_WAIT_MS);
    }
    running.delete(instance);
    removeProfile(profile);
  };
  const abort = async (reason: string) => {
    await stop();
    return new Error(`${reason}\n--- Firefox output ---\n${output}`);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
  } catch (error) {
    running.delete(instance);
    removeProfile(profile);
    throw error;
  }

  const timeoutMs = options.startupTimeoutMs ?? 120_000;
  const deadline = Date.now() + timeoutMs;
  const portFile = join(profile, "MarionetteActivePort");
  for (;;) {
    const marionettePort = await readPort(portFile);
    if (marionettePort !== undefined) {
      return {
        marionettePort,
        output: () => output,
        exited: (ms) => exitedWithin(child, ms),
        stop,
      };
    }
    if (hasExited(child)) {
      throw await abort(`Firefox exited with code ${child.exitCode} before Marionette started.`);
    }
    if (Date.now() > deadline) {
      throw await abort(`Marionette did not start within ${timeoutMs} ms.`);
    }
    await delay(100);
  }
}

async function readPort(file: string): Promise<number | undefined> {
  try {
    const port = Number.parseInt(await readFile(file, "utf8"), 10);
    return Number.isInteger(port) && port > 0 ? port : undefined;
  } catch {
    return undefined;
  }
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function exitedWithin(child: ChildProcess, ms: number): Promise<boolean> {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolve(false);
    }, ms);
    child.once("exit", onExit);
  });
}

function killNow({ child, platform }: Instance): void {
  if (hasExited(child) || child.pid === undefined) return;
  if (platform === "win32") {
    // The browser is a child of the launcher process, so end the whole tree.
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGKILL");
  }
}

/** A profile that cannot be removed is litter, not a failed measurement. */
function removeProfile(profile: string): void {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (error) {
    console.warn(`Could not remove the temporary profile ${profile}: ${String(error)}`);
  }
}
