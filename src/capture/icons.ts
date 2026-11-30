// How every SVG file that comes with a build is drawn. Computed style cannot
// tell which drawing an icon shows, or whether it shows any, so this is the
// one thing that is measured in pixels, and only within one build.

import type { Platform } from "../firefox/pins.ts";
import { type BrowserConfig, withBrowser } from "../firefox/session.ts";
import { MARKER_PROPERTY } from "../restore/restore.ts";

/** An SVG file of a build, as a browser in one state draws it. */
export interface Icon {
  /** The URL that Firefox's own documents use for it. Unique within a capture. */
  readonly url: string;
  /** Whether the file asks for the Nova pref. */
  readonly asksNova: boolean;
  /** Whether two drawings of it need not be alike: it moves, or it holds a picture that is decoded when it can be. */
  readonly unsteady: boolean;
  /** A hash of its pixels; empty if it could not be loaded. */
  readonly drawing: string;
}

/** One of a build's two archives, as far as its SVG files are concerned. */
export interface IconArchive {
  /** The URL that the archive's root has. */
  readonly root: string;
  /** The text of its chrome manifest, which says what URLs its folders have. */
  readonly manifest: string;
  readonly files: readonly {
    readonly path: string;
    readonly asksNova: boolean;
    readonly unsteady: boolean;
  }[];
}

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  dirsvc: { get(name: string, type: unknown): { clone(): { append(name: string): void } } };
};
declare const Ci: Record<string, unknown>;
declare const Cc: Record<string, { createInstance(type: unknown): unknown }>;

const ICON_SIZE = 48;

/**
 * Starts Firefox in the given state and draws every SVG file of the build.
 * Fails if the browser is not in the state asked for, if the build holds no
 * such files, or if two of them have the same URL.
 */
export async function captureIcons(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
): Promise<readonly Icon[]> {
  return withBrowser(binary, platform, config, async (client) => {
    const files = (await client.executeScript(readArchives, [])).flatMap((archive) => {
      const urlOf = urlsOf(archive);
      return archive.files.map((file) => ({ ...file, url: urlOf(file.path) }));
    });
    const urls = files.map((file) => file.url);
    if (urls.length === 0) throw new Error("The build's archives hold no SVG files.");
    const twice = urls.find((url, index) => urls.indexOf(url) !== index);
    if (twice) throw new Error(`Two SVG files of the build have the URL ${twice}.`);
    const drawn = await client.executeScript(drawIcons, [urls, ICON_SIZE, MARKER_PROPERTY]);
    const marker = config.restore?.marker ?? "";
    if (drawn.novaEnabled !== config.nova || drawn.restoreMarker !== marker) {
      throw new Error(
        `Asked for nova ${config.nova}, restore "${marker}"; the browser reports nova ${drawn.novaEnabled}, restore "${drawn.restoreMarker}".`,
      );
    }
    return files.map(({ url, asksNova, unsteady }, index) => ({
      url,
      asksNova,
      unsteady,
      drawing: drawn.drawings[index] ?? "",
    }));
  });
}

/**
 * What URL a file of an archive has, by its path there. A chrome manifest
 * gives folders beside it a URL each, with lines such as
 * `skin global classic/1.0 toolkit/skin/classic/global/`.
 */
export function urlsOf(archive: Pick<IconArchive, "root" | "manifest">): (path: string) => string {
  const folders: { path: string; url: string }[] = [];
  for (const line of archive.manifest.split("\n")) {
    const [kind, name, first = "", second = ""] = line.trim().split(/\s+/);
    if (kind === "content") folders.push({ path: first, url: `chrome://${name}/content/` });
    if (kind === "skin") folders.push({ path: second, url: `chrome://${name}/skin/` });
    if (kind === "resource") folders.push({ path: first, url: `resource://${name}/` });
  }
  // The deepest folder says what a file is called.
  const known = folders
    .filter(({ path }) => path !== "" && !path.includes("://"))
    .map(({ path, url }) => ({ path: `chrome/${path}`, url }))
    .sort((a, b) => b.path.length - a.path.length);
  return (path) => {
    const folder = known.find((each) => path.startsWith(each.path));
    return folder ? folder.url + path.slice(folder.path.length) : archive.root + path;
  };
}

/**
 * Lists the SVG files in the two archives that Firefox's files come in. Runs
 * inside Firefox: only its source is sent, so it must not use anything else
 * from this module.
 */
export function readArchives(): IconArchive[] {
  interface Zip {
    open(file: unknown): void;
    close(): void;
    findEntries(pattern: string): Iterable<string>;
    getInputStream(path: string): unknown;
  }
  interface Stream {
    init(stream: unknown): void;
    available(): number;
    read(count: number): string;
    close(): void;
  }
  return [
    { folder: "GreD", root: "resource://gre/" },
    { folder: "XCurProcD", root: "resource:///" },
  ].map(({ folder, root }) => {
    const file = Services.dirsvc.get(folder, Ci.nsIFile).clone();
    file.append("omni.ja");
    const zip = Cc["@mozilla.org/libjar/zip-reader;1"]?.createInstance(Ci.nsIZipReader) as Zip;
    zip.open(file);
    const textOf = (path: string) => {
      const stream = Cc["@mozilla.org/scriptableinputstream;1"]?.createInstance(
        Ci.nsIScriptableInputStream,
      ) as Stream;
      stream.init(zip.getInputStream(path));
      let text = "";
      for (let count = stream.available(); count > 0; count = stream.available()) {
        text += stream.read(count);
      }
      stream.close();
      return text;
    };
    const archive = {
      root,
      manifest: textOf("chrome/chrome.manifest"),
      files: [...zip.findEntries("*.svg")].map((path) => {
        const text = textOf(path);
        return {
          path,
          asksNova: text.includes("browser.nova.enabled"),
          unsteady: /<animate|<set\b|@keyframes|\banimation\b|<image\b/.test(text),
        };
      }),
    };
    zip.close();
    return archive;
  });
}

/**
 * Draws SVG files as images in the browser window, `size` pixels square and
 * in colours of their own for what an icon takes from its surroundings, and
 * returns a hash of each drawing. Runs inside Firefox: only its source is
 * sent, so it must not use anything else from this module.
 */
export async function drawIcons(
  urls: string[],
  size: number,
  markerProperty: string,
): Promise<{ novaEnabled: boolean; restoreMarker: string; drawings: string[] }> {
  const html = "http://www.w3.org/1999/xhtml";
  const columns = Math.floor(window.innerWidth / size);
  const rows = Math.floor(window.innerHeight / size);
  const board = document.createElementNS(html, "div") as HTMLElement;
  board.style.cssText =
    "position: fixed; inset: 0; z-index: 2147483647; background: white;" +
    "fill: rgb(200, 40, 0); stroke: rgb(0, 40, 200); fill-opacity: 0.8; stroke-opacity: 0.6";
  document.documentElement.append(board);
  const canvas = document.createElementNS(html, "canvas") as HTMLCanvasElement;
  canvas.width = columns * size;
  canvas.height = rows * size;
  const context = canvas.getContext("2d", {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D & {
    drawWindow(
      window: Window,
      x: number,
      y: number,
      width: number,
      height: number,
      background: string,
    ): void;
  };

  const drawings: string[] = [];
  while (drawings.length < urls.length) {
    const failed = new Set<string>();
    const page = urls.slice(drawings.length, drawings.length + columns * rows);
    const placed = page.map((url, index) => ({
      url,
      x: (index % columns) * size,
      y: Math.floor(index / columns) * size,
    }));
    board.replaceChildren();
    await Promise.all(
      placed.map(({ url, x, y }) => {
        const image = document.createElementNS(html, "img") as HTMLImageElement;
        image.style.cssText =
          `position: absolute; left: ${x}px; top: ${y}px; width: ${size}px; height: ${size}px;` +
          "-moz-context-properties: fill, fill-opacity, stroke, stroke-opacity";
        image.src = url;
        board.append(image);
        return image.decode().catch(() => failed.add(url));
      }),
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    context.drawWindow(window, 0, 0, canvas.width, canvas.height, "white");
    for (const { url, x, y } of placed) {
      const { data } = context.getImageData(x, y, size, size);
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      const text = Array.from(hash.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0"));
      drawings.push(failed.has(url) ? "" : text.join(""));
    }
  }
  board.remove();
  return {
    novaEnabled: Services.prefs.getBoolPref("browser.nova.enabled"),
    restoreMarker: getComputedStyle(document.documentElement).getPropertyValue(markerProperty),
    drawings,
  };
}
