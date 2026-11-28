import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import type { Platform } from "./pins.ts";

const run = promisify(execFile);

export type PrefValue = boolean | number | string;

export interface LaunchOptions {
  readonly binary: string;
  readonly platform: Platform;
  readonly prefs: Readonly<Record<string, PrefValue>>;
  readonly startupTimeoutMs?: number;
}

export interface RunningFirefox {
  readonly marionettePort: number;
  /** The most recent stdout and stderr of the browser, for diagnostics. */
  output(): string;
  /** Waits for Firefox to exit, kills it if it does not, and removes its profile. */
  stop(): Promise<void>;
}

const LAUNCH_ENV = {
  MOZ_HEADLESS: "1",
  MOZ_HEADLESS_WIDTH: "1280",
  MOZ_HEADLESS_HEIGHT: "800",
  // Without this, switching Marionette to chrome context is refused.
  MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1",
  // Lets release builds use the dummy Remote Settings server that Marionette
  // configures. Otherwise Mozilla can change the UI of a pinned build: 161.0
  // with Nova off fetches a notice bar that moves the content area down.
  MOZ_REMOTE_SETTINGS_DEVTOOLS: "1",
};

const PLATFORM_ARGS: Readonly<Record<Platform, readonly string[]>> = {
  linux: [],
  // Keeps the launcher process alive as the parent of the real browser process.
  win32: ["--wait-for-browser"],
  darwin: ["-foreground"],
};

const OUTPUT_TAIL = 4000;
const EXIT_GRACE_MS = 15_000;

/**
 * Starts headless Firefox on a fresh temporary profile with Marionette
 * listening on a port of its own choosing, and resolves once that port is known.
 */
export async function launchFirefox(options: LaunchOptions): Promise<RunningFirefox> {
  const profile = await mkdtemp(join(tmpdir(), "yesterfox-profile-"));
  const prefs = { ...options.prefs, "marionette.port": 0 };
  const userJs = Object.entries(prefs)
    .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
    .join("");
  await writeFile(join(profile, "user.js"), userJs);

  const child = spawn(
    options.binary,
    ["--marionette", "--no-remote", "--profile", profile, ...PLATFORM_ARGS[options.platform]],
    { env: { ...process.env, ...LAUNCH_ENV }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  const keep = (chunk: Buffer) => {
    output = (output + chunk.toString("utf8")).slice(-OUTPUT_TAIL);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);

  const stop = async () => {
    if (!(await exitedWithin(child, EXIT_GRACE_MS))) {
      await kill(child, options.platform);
      await exitedWithin(child, EXIT_GRACE_MS);
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  const abort = async (reason: string) => {
    await kill(child, options.platform);
    await stop();
    return new Error(`${reason}\n--- Firefox output ---\n${output}`);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
  } catch (error) {
    await rm(profile, { recursive: true, force: true });
    throw error;
  }

  const timeoutMs = options.startupTimeoutMs ?? 120_000;
  const deadline = Date.now() + timeoutMs;
  const portFile = join(profile, "MarionetteActivePort");
  for (;;) {
    const marionettePort = await readPort(portFile);
    if (marionettePort !== undefined) return { marionettePort, output: () => output, stop };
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

async function kill(child: ChildProcess, platform: Platform): Promise<void> {
  if (hasExited(child) || child.pid === undefined) return;
  if (platform === "win32") {
    // The browser is a child of the launcher process, so end the whole tree.
    await run("taskkill", ["/pid", String(child.pid), "/T", "/F"]).catch(() => {});
  } else {
    child.kill("SIGKILL");
  }
}
