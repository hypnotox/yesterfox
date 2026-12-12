import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import type { BuildPin, Platform } from "./pins.ts";

const run = promisify(execFile);

const DOWNLOAD_ATTEMPTS = 3;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

const LAYOUT: Readonly<Record<Platform, { archive: string; binary: readonly string[] }>> = {
  linux: { archive: "download.tar.xz", binary: ["firefox", "firefox"] },
  // Not "setup.exe": the installer contains a file of that name and would overwrite itself.
  win32: { archive: "download.exe", binary: ["core", "firefox.exe"] },
  darwin: { archive: "download.dmg", binary: ["Firefox.app", "Contents", "MacOS", "firefox"] },
};

const UNPACK: Readonly<Record<Platform, (archive: string, dir: string) => Promise<void>>> = {
  async linux(archive, dir) {
    await run("tar", ["-xJf", archive, "-C", dir]);
  },
  // The Windows installer is a 7-Zip self-extracting archive.
  async win32(archive, dir) {
    await run("7z", ["x", "-y", "-bso0", "-bsp0", `-o${dir}`, archive]);
  },
  async darwin(archive, dir) {
    const mount = join(dir, "mount");
    await mkdir(mount);
    await run("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", mount, archive]);
    try {
      // Nightly's bundle is `Firefox Nightly.app`; each is installed under
      // one name, so that the binary is found in one place.
      const apps = (await readdir(mount)).filter((name) => name.endsWith(".app"));
      if (apps.length !== 1)
        throw new Error(`Expected one app in ${archive}, found ${apps.join(", ")}.`);
      await run("cp", ["-R", join(mount, apps[0] as string), join(dir, "Firefox.app")]);
    } finally {
      await run("hdiutil", ["detach", mount, "-force"]);
    }
  },
};

/** The folder under the cache directory that a pinned build is unpacked into. */
export function buildFolder(pin: BuildPin, platform: Platform): string {
  return `firefox-${pin.version}-${platform}`;
}

/**
 * Downloads and unpacks a pinned build unless `cacheDir` already holds it,
 * and returns the path of its Firefox binary. A download whose SHA-256 does
 * not match the pin is rejected.
 */
export async function installBuild(
  pin: BuildPin,
  platform: Platform,
  cacheDir: string,
): Promise<string> {
  const dir = join(cacheDir, buildFolder(pin, platform));
  const binary = join(dir, ...LAYOUT[platform].binary);
  const marker = join(dir, "installed.sha256");
  if ((await readText(marker)) === pin.sha256) return binary;

  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const archive = join(dir, LAYOUT[platform].archive);
  await download(pin.url, archive);
  const actual = await sha256(archive);
  if (actual !== pin.sha256) {
    throw new Error(`Hash mismatch for ${pin.url}: expected ${pin.sha256}, got ${actual}`);
  }
  await UNPACK[platform](archive, dir);
  await rm(archive);
  await writeFile(marker, pin.sha256);
  return binary;
}

async function download(url: string, file: string): Promise<void> {
  let failure: unknown;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
      await writeFile(file, response.body);
      return;
    } catch (error) {
      failure = error;
      if (attempt < DOWNLOAD_ATTEMPTS) await delay(attempt * 2000);
    }
  }
  throw new Error(`Download failed for ${url} after ${DOWNLOAD_ATTEMPTS} attempts.`, {
    cause: failure,
  });
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8");
  } catch {
    return undefined;
  }
}
