import { type ChildProcess, execFile, spawn, spawnSync } from "node:child_process";
import { realpathSync, rmSync } from "node:fs";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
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
  /** Called with the id of the process started, as soon as it has started. */
  readonly onStart?: (pid: number | undefined) => void;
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

/** One row of the system's list of processes. */
export interface ProcessEntry {
  readonly pid: number;
  readonly parentPid: number;
  /** The file the process runs, where the system lists it: on Windows. */
  readonly executable: string | undefined;
  readonly commandLine: string;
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
// Folders that this process writes but nothing may find after it, removed
// the same way.
const leftovers = new Set<string>();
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
    for (const path of leftovers) rmSync(path, { recursive: true, force: true });
    leftovers.clear();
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
 * Removes the folder `path` when this process ends: when it exits, also on
 * an uncaught error, and when it is interrupted, terminated, or hung up on,
 * as a cancelled or timed-out job is. Only a process killed outright leaves
 * it behind.
 */
export function removeWhenEnded(path: string): void {
  handleSignals();
  leftovers.add(path);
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

  const args = [
    "--marionette",
    "--no-remote",
    "--profile",
    profile,
    ...PLATFORM_ARGS[options.platform],
  ];
  const child = spawn(options.binary, args, {
    env: { ...process.env, ...AUTOMATION_ENV, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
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
  options.onStart?.(child.pid);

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

/**
 * The processes still running a program from the folder of any of
 * `binaries`, the builds this process started browsers from. Whatever a
 * browser started runs from its build's folder, whichever of its processes
 * has ended, so this finds what is left of every browser of these builds.
 * Fails while a browser started here is still running, as its processes
 * would be found too; another run using the same build at the same time
 * would be found as well.
 */
export async function leftoverProcesses(
  binaries: readonly string[],
  platform: Platform,
): Promise<ProcessEntry[]> {
  if (running.size > 0) {
    const pids = [...running].map(({ child }) => child.pid);
    throw new Error(`Browsers started here are still running: ${pids.join(", ")}.`);
  }
  const folders = binaries.flatMap((binary) => {
    const folder = dirname(resolve(binary));
    return [folder, realpathSync(folder)];
  });
  return runningFrom(folders, platform, await listProcesses(platform));
}

/** The processes in `table` whose program lies in one of `folders`, in the order of `table`. */
export function runningFrom(
  folders: readonly string[],
  platform: Platform,
  table: readonly ProcessEntry[],
): ProcessEntry[] {
  const windows = platform === "win32";
  const separator = windows ? "\\" : "/";
  const comparable = (path: string) => (windows ? path.toLowerCase() : path);
  const prefixes = folders.map((folder) =>
    comparable(folder.endsWith(separator) ? folder : folder + separator),
  );
  return table.filter((entry) => {
    // Where no file is listed, the command line starts with it, quoted on
    // Windows if it holds a space.
    const program = comparable(entry.executable ?? entry.commandLine.replace(/^"/, ""));
    return prefixes.some((prefix) => program.startsWith(prefix));
  });
}

/**
 * Reads the list of processes that `ps -A -ww -o pid=,ppid=,args=` writes:
 * a process id, a parent id, and a command line on each line.
 */
export function parseProcessText(text: string): ProcessEntry[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const match = /^\s*(\d+)\s+(\d+)\s?(.*)$/.exec(line);
      if (!match) throw new Error(`Not a process as ps lists it: ${line}`);
      return {
        pid: Number(match[1]),
        parentPid: Number(match[2]),
        executable: undefined,
        commandLine: match[3] ?? "",
      };
    });
}

/**
 * Reads the list of processes that PowerShell's `ConvertTo-Json` writes for
 * `Win32_Process` rows with ProcessId, ParentProcessId, ExecutablePath, and
 * CommandLine: an object for one row, a list for several.
 */
export function parseProcessTable(json: string): ProcessEntry[] {
  const parsed: unknown = JSON.parse(json);
  const rows: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  return rows.map((row) => {
    const { ProcessId, ParentProcessId, ExecutablePath, CommandLine } = (row ?? {}) as Record<
      string,
      unknown
    >;
    if (typeof ProcessId !== "number" || typeof ParentProcessId !== "number") {
      throw new Error(`Not a process as PowerShell lists it: ${JSON.stringify(row)}`);
    }
    return {
      pid: ProcessId,
      parentPid: ParentProcessId,
      executable: typeof ExecutablePath === "string" ? ExecutablePath : undefined,
      commandLine: typeof CommandLine === "string" ? CommandLine : "",
    };
  });
}

const runFile = promisify(execFile);

async function listProcesses(platform: Platform): Promise<ProcessEntry[]> {
  const options = { timeout: 60_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true };
  if (platform !== "win32") {
    // -A rather than -e, which is something else on macOS.
    const { stdout } = await runFile("ps", ["-A", "-ww", "-o", "pid=,ppid=,args="], options);
    return parseProcessText(stdout);
  }
  const { stdout } = await runFile(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress",
    ],
    options,
  );
  return parseProcessTable(stdout);
}

/** A profile that cannot be removed is litter, not a failed measurement. */
function removeProfile(profile: string): void {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (error) {
    console.warn(`Could not remove the temporary profile ${profile}: ${String(error)}`);
  }
}
