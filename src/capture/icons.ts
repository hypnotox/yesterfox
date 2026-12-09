// How every SVG file that comes with a build is drawn, and what stands beside
// them: icons that come from elsewhere or are shown elsewhere, and a web page's
// own content. Computed style cannot tell which drawing an icon shows, or
// whether it shows any, so this is the one thing that is measured in pixels,
// and drawings are compared only as one browser draws them.

import { createHash } from "node:crypto";
import type { Platform } from "../firefox/pins.ts";
import { type BrowserConfig, withBrowser } from "../firefox/session.ts";
import type { MarionetteClient } from "../marionette/client.ts";
import { MARKER_PROPERTY } from "../restore/restore.ts";

/** Something that a browser in one state has drawn, in most cases an SVG file of the build. */
export interface Icon {
  /** A URL that gives the file, or what else was drawn. Unique within a capture. */
  readonly name: string;
  /**
   * What it is: a file of the build's archives, an icon of Firefox that is
   * asked for or shown in another way, or something of a site's own.
   */
  readonly kind: "file" | "icon" | "site";
  /** Whether what is drawn asks for the Nova pref. */
  readonly asksNova: boolean;
  /** Whether two drawings of it need not be alike: it moves, or it holds a picture that is decoded when it can be. */
  readonly unsteady: boolean;
  /**
   * Its pixels if it asks for the Nova pref, as the restore draws those anew
   * and they are compared with a tolerance, and a hash of them otherwise;
   * `BLANK` if none shows, and empty if it could not be loaded.
   */
  readonly drawing: string;
}

/** The drawing of something of which nothing shows. */
export const BLANK = "blank";

/** What a drawing begins with that is given as pixels, red, green, and blue of each in base 64. */
export const PIXELS = "pixels:";

/** An element of an SVG file. */
export interface IconNode {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly IconNode[];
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
    /** The root element of a file that asks for the Nova pref; null of any other. */
    readonly root: IconNode | null;
  }[];
}

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  io: {
    newURI(url: string): unknown;
    newFileURI(file: unknown): unknown;
    getProtocolHandler(scheme: string): {
      QueryInterface(type: unknown): {
        setSubstitution(name: string, url: unknown): void;
        resolveURI(url: unknown): string;
      };
    };
  };
  scriptSecurityManager: { getSystemPrincipal(): unknown };
  dirsvc: { get(name: string, type: unknown): { clone(): { append(name: string): void } } };
};
declare const ChromeUtils: { importESModule(url: string): Record<string, unknown> };
declare const Ci: Record<string, unknown>;
declare const Cc: Record<
  string,
  { createInstance(type: unknown): unknown; getService(type: unknown): unknown }
>;

const ICON_SIZE = 48;

// A site's own SVG, with the classes of Firefox's icons, in a page and as the
// icon of the site. The rules must leave it alone.
const svgOf = (drawings: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${ICON_SIZE}" height="${ICON_SIZE}"><style>rect { opacity: 0.9 }</style>${drawings}</svg>`;
const NOVA_DRAWING = '<g class="nova"><rect x="8" width="8" height="16" fill="blue"/></g>';
const OWN_ICON = svgOf(NOVA_DRAWING);
const OWN_SVG = svgOf(
  `<g class="proton"><rect width="8" height="16" fill="red"/></g>${NOVA_DRAWING}`,
);
const asImage = (url: string) => `<img src="${url}" width="${ICON_SIZE}" height="${ICON_SIZE}">`;
const svgUrl = (svg: string) => `data:image/svg+xml;base64,${btoa(svg)}`;

/**
 * Icons that the rules must reach although no file of the archives is named
 * by that URL: others by which Firefox's files are asked for, by an override
 * in a manifest, by what an add-on of Firefox registers while it runs, and
 * with a fragment. `page-icon:` with a page that has no icon gives Firefox's
 * default one.
 */
const OTHER_ICONS = [
  "page-icon:https://no-icon.yesterfox.invalid/",
  "chrome://browser/skin/canvas.svg",
  "chrome://mozapps/skin/extensions/category-themes.svg",
  "chrome://formautofill/content/formfill-anchor.svg",
  "chrome://formautofill/content/icon-credit-card-generic.svg",
  "chrome://global/skin/icons/close.svg#yesterfox",
];

/** A page whose icon is an SVG file of its own, which the rules must leave alone. */
const SITE = "https://site.yesterfox.invalid/";
const SITE_ICON = `page-icon:${SITE}`;

/** An icon of Firefox of which a web page shows a copy, which rules must tell from it by its URL. */
const COPIED = "chrome://browser/skin/back.svg";

/** What a web page shows, as HTML; among it a copy of an icon of Firefox. */
const inAPage = (copy: string): readonly { name: string; kind: Icon["kind"]; html: string }[] => [
  ...[
    "chrome://global/skin/icons/close.svg",
    "chrome://global/skin/media/audio.svg",
    "resource://usercontext-content/briefcase.svg",
  ].map((url) => ({ name: `${url} in a web page`, kind: "icon" as const, html: asImage(url) })),
  { name: "an SVG element of a web page", kind: "site", html: OWN_SVG },
  { name: "an SVG image of a web page", kind: "site", html: asImage(svgUrl(OWN_SVG)) },
  { name: "a copy of an icon of Firefox in a web page", kind: "site", html: asImage(svgUrl(copy)) },
  {
    name: "HTML of a web page",
    kind: "site",
    html: `<i class="proton" style="background: red"></i><i class="nova" style="background: blue"></i>`,
  },
];

/**
 * Starts Firefox in the given state and draws every SVG file of the build and
 * what is listed above. Fails if the browser is not in the state asked for, if
 * the build holds no such files, or if two of them have the same URL.
 */
export async function captureIcons(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
): Promise<readonly Icon[]> {
  return withBrowser(binary, platform, config, async (client) => {
    const found = (await client.executeScript(readArchives, [])).flatMap((archive) => {
      const urlOf = urlsOf(archive);
      return archive.files.map((file) => ({ ...file, name: urlOf(file.path) }));
    });
    if (found.length === 0) throw new Error("The build's archives hold no SVG files.");
    const files = found.map(({ name, asksNova, unsteady }) => ({
      name,
      kind: "file" as const,
      asksNova,
      unsteady,
    }));
    const copied = found.find(({ name }) => name === COPIED)?.root;
    if (!copied) throw new Error(`The build has no ${COPIED} that asks for the Nova pref.`);
    const shown = inAPage(withoutProton(copied));
    await client.executeScript(giveIcon, [SITE, svgUrl(OWN_ICON)]);
    const icons = [
      ...files,
      ...OTHER_ICONS.map((name) => ({
        name,
        kind: "icon" as const,
        asksNova: true,
        unsteady: false,
      })),
      { name: SITE_ICON, kind: "site" as const, asksNova: false, unsteady: false },
    ];
    const urls = icons.map((icon) => icon.name);
    const twice = urls.find((url, index) => urls.indexOf(url) !== index);
    if (twice) throw new Error(`Two SVG files of the build have the URL ${twice}.`);
    const drawn = await draw(
      client,
      config,
      urls,
      icons.map((icon) => icon.asksNova),
    );
    const inPage = await client.executeScript(drawInPage, [
      shown.map((each) => each.html),
      shown.map((each) => each.kind === "icon"),
      ICON_SIZE,
      BLANK,
      PIXELS,
    ]);
    return [
      ...icons.map((icon, index) => ({ ...icon, drawing: drawn[index] ?? "" })),
      ...shown.map(({ name, kind }, index) => ({
        name,
        kind,
        asksNova: kind === "icon",
        unsteady: false,
        drawing: inPage[index] ?? "",
      })),
    ];
  });
}

const FOLDER = "yesterfox-icons";

/**
 * The URL that a file in a folder of this machine is drawn by, served as
 * `resource://<host>/`: by default the host of `captureFiles`.
 */
export const urlInFolder = (name: string, host: string = FOLDER) => `resource://${host}/${name}`;

/**
 * Starts Firefox in the given state and draws the files of a folder, by the
 * names in it, as `captureIcons` does; pixels of each.
 */
export async function captureFiles(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  folder: string,
  names: readonly string[],
): Promise<readonly string[]> {
  return withBrowser(binary, platform, config, async (client) => {
    await client.executeScript(serveFolder, [FOLDER, folder]);
    return draw(
      client,
      config,
      names.map((name) => urlInFolder(name)),
      names.map(() => true),
    );
  });
}

/**
 * Starts Firefox in the given state and draws what the given URLs give, as
 * `captureIcons` does; pixels of each. Fails if the browser is not in the
 * state asked for.
 */
export async function captureUrls(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  urls: readonly string[],
): Promise<readonly string[]> {
  return withBrowser(binary, platform, config, (client) =>
    draw(
      client,
      config,
      urls,
      urls.map(() => true),
    ),
  );
}

/** Files of a folder of this machine, served in the browser as `resource://<host>/`. */
export interface Folder {
  readonly dir: string;
  readonly names: readonly string[];
  /** The default is the host of `captureFiles`, whose URLs `urlInFolder` gives. */
  readonly host?: string;
}

/** What one browser is asked about icons and image URLs; everything is optional. */
export interface IconQuestions {
  /** URLs to draw, with pixels of each. */
  readonly urls?: readonly string[];
  /** Folders whose files are drawn by name, with pixels of each. Each needs a host of its own. */
  readonly folders?: readonly Folder[];
  /** URLs to load as images, to tell whether each loads and draws something (`loadImages`). */
  readonly loading?: readonly string[];
  /** Whether to read the text of every SVG file in the build's archives. */
  readonly texts?: boolean;
  /** URLs to follow to where they lead in the build's archives (`placesOf`). */
  readonly places?: readonly string[];
}

/** The answers, in the order asked; empty where nothing was asked. */
export interface IconAnswers {
  readonly urls: readonly string[];
  /** One list of drawings for each folder, by its names. */
  readonly folders: readonly (readonly string[])[];
  readonly loading: readonly UrlLoad[];
  readonly archives: readonly SvgArchive[];
  readonly places: readonly (string | null)[];
}

/**
 * Starts Firefox in the given state and answers what is asked about icons in
 * that one browser, so that a build is asked several things without a
 * browser for each: drawings as `captureUrls` and `captureFiles` make them,
 * whether image URLs load, the text of its SVG files, and where URLs lead.
 * Fails if the browser is not in the state asked for, or if two folders are
 * given one host.
 */
export async function askAboutIcons(
  binary: string,
  platform: Platform,
  config: BrowserConfig,
  asked: IconQuestions,
): Promise<IconAnswers> {
  const folders = asked.folders ?? [];
  const hosts = folders.map((folder) => folder.host ?? FOLDER);
  const twice = hosts.find((host, index) => hosts.indexOf(host) !== index);
  if (twice) throw new Error(`Two folders are given the host ${twice}.`);
  return withBrowser(binary, platform, config, async (client) => {
    for (const [index, folder] of folders.entries()) {
      await client.executeScript(serveFolder, [hosts[index] ?? FOLDER, folder.dir]);
    }
    const urls = asked.urls ?? [];
    const inFolders = folders.map((folder, index) =>
      folder.names.map((name) => urlInFolder(name, hosts[index])),
    );
    // Always drawn, even if nothing is: that is what checks the browser's state.
    const all = [...urls, ...inFolders.flat()];
    const drawn = await draw(
      client,
      config,
      all,
      all.map(() => true),
    );
    const rest = drawn.slice(urls.length);
    const folderDrawings = inFolders.map((each) => rest.splice(0, each.length));
    const loading = asked.loading ?? [];
    const places = asked.places ?? [];
    return {
      urls: drawn.slice(0, urls.length),
      folders: folderDrawings,
      loading:
        loading.length > 0 ? await client.executeScript(loadImages, [[...loading], ICON_SIZE]) : [],
      archives: asked.texts ? await client.executeScript(readSvgTexts, []) : [],
      places: places.length > 0 ? await client.executeScript(placesOf, [[...places]]) : [],
    };
  });
}

/** Draws the given URLs in a browser, which must be in the state asked for. */
async function draw(
  client: MarionetteClient,
  config: BrowserConfig,
  urls: readonly string[],
  wantPixels: readonly boolean[],
): Promise<string[]> {
  const drawn = await client.executeScript(drawIcons, [
    [...urls],
    [...wantPixels],
    ICON_SIZE,
    MARKER_PROPERTY,
    BLANK,
    PIXELS,
  ]);
  const marker = config.restore?.marker ?? "";
  if (drawn.novaEnabled !== config.nova || drawn.restoreMarker !== marker) {
    throw new Error(
      `Asked for nova ${config.nova}, restore "${marker}"; the browser reports nova ${drawn.novaEnabled}, restore "${drawn.restoreMarker}".`,
    );
  }
  return drawn.drawings;
}

/**
 * Makes the files of a folder of this machine available as `resource://name/`.
 * Runs inside Firefox: only its source is sent, so it must not use anything
 * else from this module.
 */
export function serveFolder(name: string, folder: string): void {
  const file = Cc["@mozilla.org/file/local;1"]?.createInstance(Ci.nsIFile) as {
    initWithPath(path: string): void;
  };
  file.initWithPath(folder);
  const handler = Services.io
    .getProtocolHandler("resource")
    .QueryInterface(Ci.nsIResProtocolHandler);
  handler.setSubstitution(name, Services.io.newFileURI(file));
}

/**
 * The file with the given root as it would be if Mozilla removed Proton's drawing from it and left
 * nothing of the switch between the designs, as it has done with some.
 */
export function withoutProton(root: IconNode): string {
  const children = root.children.flatMap((child) => {
    if (child.tag === "style" || child.attributes.class === "proton") return [];
    return child.attributes.class === "nova" && child.tag === "g" ? child.children : [child];
  });
  return writeSvg({ ...root, children });
}

/**
 * The file with the given root holding Proton's drawing alone, with nothing of
 * the switch between the designs: what stands in for Proton's drawing in a
 * build that no longer shows it. The group of Proton's drawing is kept, since
 * what it states is part of the drawing.
 */
export function protonOnly(root: IconNode): string {
  const children = root.children.filter(
    (child) => child.tag !== "style" && child.attributes.class !== "nova",
  );
  return writeSvg({ ...root, children });
}

/** The text of an SVG file, without the classes that tell the designs apart. */
function writeSvg(node: IconNode): string {
  const attributes = Object.entries(node.attributes)
    .filter(([name]) => name !== "class")
    .map(
      ([name, value]) =>
        ` ${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`,
    );
  return `<${node.tag}${attributes.join("")}>${node.children.map(writeSvg).join("")}</${node.tag}>`;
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
  const treeOf = (element: Element): IconNode => ({
    tag: element.localName,
    attributes: Object.fromEntries(
      Array.from(element.attributes, (attribute) => [attribute.name, attribute.value]),
    ),
    children: Array.from(element.children, treeOf),
  });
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
        const asksNova = text.includes("browser.nova.enabled");
        const parsed = asksNova && new DOMParser().parseFromString(text, "image/svg+xml");
        return {
          path,
          root: parsed ? treeOf(parsed.documentElement) : null,
          asksNova,
          unsteady: /<animate|<set\b|@keyframes|\banimation\b|<image\b/.test(text),
        };
      }),
    };
    zip.close();
    return archive;
  });
}

/** One of a build's two archives, with the text of every SVG file in it. */
export interface SvgArchive {
  /** The URL that the archive's root has. */
  readonly root: string;
  /** The text of its chrome manifest, which says what URLs its folders have. */
  readonly manifest: string;
  /** Each file's path in the archive and its bytes, one character each. */
  readonly files: readonly { readonly path: string; readonly text: string }[];
}

/** An SVG file of a build, as far as telling it again in another build is concerned. */
export interface SvgFile {
  /** The URL that its archive's root has. */
  readonly archive: string;
  /** Its path in the archive. */
  readonly path: string;
  /** The URL that the archive's manifest gives it. */
  readonly url: string;
  /** The SHA-256 of its bytes, in hex. */
  readonly sha256: string;
  readonly asksNova: boolean;
  /** Whether two drawings of it need not be alike, as for `Icon`. */
  readonly unsteady: boolean;
}

// The same tests as `readArchives` makes in the browser.
const ASKS_NOVA = "browser.nova.enabled";
const UNSTEADY = /<animate|<set\b|@keyframes|\banimation\b|<image\b/;

/** What the SVG files of the given archives are. */
export function svgFilesOf(archives: readonly SvgArchive[]): SvgFile[] {
  return archives.flatMap((archive) => {
    const urlOf = urlsOf(archive);
    return archive.files.map(({ path, text }) => ({
      archive: archive.root,
      path,
      url: urlOf(path),
      sha256: createHash("sha256").update(text, "latin1").digest("hex"),
      asksNova: text.includes(ASKS_NOVA),
      unsteady: UNSTEADY.test(text),
    }));
  });
}

/**
 * Reads the text of every SVG file in the two archives that Firefox's files
 * come in. Runs inside Firefox: only its source is sent, so it must not use
 * anything else from this module.
 */
export function readSvgTexts(): SvgArchive[] {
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
      files: [...zip.findEntries("*.svg")].map((path) => ({ path, text: textOf(path) })),
    };
    zip.close();
    return archive;
  });
}

/**
 * Finds every URL by which the text files in Firefox's archives name one of
 * the given files, which are named by the archives' own URLs. A file can have
 * several: a manifest can let one URL stand for another, and an add-on of
 * Firefox registers some while it runs. Runs inside Firefox: only its source
 * is sent, so it must not use anything else from this module.
 */
export function findUrls(archiveUrls: string[]): string[][] {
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
  const registry = Cc["@mozilla.org/chrome/chrome-registry;1"]?.getService(
    Ci.nsIChromeRegistry,
  ) as { convertChromeURL(url: unknown): { spec: string } };
  const resources = Services.io
    .getProtocolHandler("resource")
    .QueryInterface(Ci.nsIResProtocolHandler);
  // Where a URL leads, step by step, to a place in an archive.
  const placeOf = (url: string): string | undefined => {
    let at = url;
    for (let steps = 0; steps < 5; steps++) {
      try {
        const uri = Services.io.newURI(at);
        if (at.startsWith("chrome:")) at = registry.convertChromeURL(uri).spec;
        else if (at.startsWith("resource:")) at = resources.resolveURI(uri);
        else return at;
      } catch {
        return undefined;
      }
    }
    return undefined;
  };
  const named = new Set<string>();
  for (const folder of ["GreD", "XCurProcD"]) {
    const file = Services.dirsvc.get(folder, Ci.nsIFile).clone();
    file.append("omni.ja");
    const zip = Cc["@mozilla.org/libjar/zip-reader;1"]?.createInstance(Ci.nsIZipReader) as Zip;
    zip.open(file);
    for (const path of zip.findEntries("*.(css|mjs|js|xhtml|html|json|ftl|manifest)")) {
      const stream = Cc["@mozilla.org/scriptableinputstream;1"]?.createInstance(
        Ci.nsIScriptableInputStream,
      ) as Stream;
      stream.init(zip.getInputStream(path));
      let text = "";
      for (let count = stream.available(); count > 0; count = stream.available()) {
        text += stream.read(count);
      }
      stream.close();
      for (const [url] of text.matchAll(
        /(?:chrome|resource):\/\/[\w.-]+\/[\w./@%+-]+\.(?:svg|png)/g,
      )) {
        named.add(url);
      }
    }
    zip.close();
  }
  const urlsAt = new Map<string, string[]>();
  for (const url of named) {
    const place = placeOf(url);
    if (place) urlsAt.set(place, [...(urlsAt.get(place) ?? []), url]);
  }
  return archiveUrls.map((url) => (urlsAt.get(placeOf(url) ?? "") ?? []).sort());
}

/**
 * Where each URL leads in the build's archives, following chrome manifests
 * and `resource://` hosts step by step, as `findUrls` does; null where it
 * leads nowhere. Two URLs that lead to the same place give the same file.
 * Runs inside Firefox: only its source is sent, so it must not use anything
 * else from this module.
 */
export function placesOf(urls: string[]): (string | null)[] {
  const registry = Cc["@mozilla.org/chrome/chrome-registry;1"]?.getService(
    Ci.nsIChromeRegistry,
  ) as { convertChromeURL(url: unknown): { spec: string } };
  const resources = Services.io
    .getProtocolHandler("resource")
    .QueryInterface(Ci.nsIResProtocolHandler);
  return urls.map((url) => {
    let at = url;
    for (let steps = 0; steps < 5; steps++) {
      try {
        const uri = Services.io.newURI(at);
        if (at.startsWith("chrome:")) at = registry.convertChromeURL(uri).spec;
        else if (at.startsWith("resource:")) at = resources.resolveURI(uri);
        else return at;
      } catch {
        return null;
      }
    }
    return null;
  });
}

/** How an image URL fared when loaded in the browser window. */
export interface UrlLoad {
  readonly url: string;
  /** Whether it decoded as an image, of a size above nothing. */
  readonly loads: boolean;
  /** Pixels that are not white where it is drawn on white in the window. */
  readonly painted: number;
  /** Pixels that are not transparent where it is drawn alone on a transparent canvas. */
  readonly opaque: number;
}

/**
 * Loads each URL as an image in the browser window, `size` pixels square, and
 * tells whether it loads and how much of it is drawn. Both ways of drawing
 * are needed: an image that failed shows a broken-image sign in the window,
 * which only `loads` tells from a drawing, white on white shows only on the
 * transparent canvas, and some animated files only in the window. Runs inside
 * Firefox: only its source is sent, so it must not use anything else from
 * this module.
 */
export async function loadImages(urls: string[], size: number): Promise<UrlLoad[]> {
  const html = "http://www.w3.org/1999/xhtml";
  const columns = Math.floor(window.innerWidth / size);
  const rows = Math.floor(window.innerHeight / size);
  const board = document.createElementNS(html, "div") as HTMLElement;
  board.style.cssText =
    "position: fixed; inset: 0; z-index: 2147483647; background: white;" +
    "fill: rgb(200, 40, 0); stroke: rgb(0, 40, 200); fill-opacity: 0.8; stroke-opacity: 0.6";
  document.documentElement.append(board);
  const newCanvas = (width: number, height: number) => {
    const canvas = document.createElementNS(html, "canvas") as HTMLCanvasElement;
    canvas.width = width;
    canvas.height = height;
    return canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D & {
      drawWindow(
        window: Window,
        x: number,
        y: number,
        width: number,
        height: number,
        background: string,
      ): void;
    };
  };
  const windowContext = newCanvas(columns * size, rows * size);
  const alone = newCanvas(size, size);

  const loads: UrlLoad[] = [];
  while (loads.length < urls.length) {
    const page = urls.slice(loads.length, loads.length + columns * rows);
    board.replaceChildren();
    const placed = page.map((url, index) => {
      const image = document.createElementNS(html, "img") as HTMLImageElement;
      const [x, y] = [(index % columns) * size, Math.floor(index / columns) * size];
      image.style.cssText =
        `position: absolute; left: ${x}px; top: ${y}px; width: ${size}px; height: ${size}px;` +
        "-moz-context-properties: fill, fill-opacity, stroke, stroke-opacity";
      image.src = url;
      board.append(image);
      return { url, image, x, y };
    });
    const decoded = await Promise.all(
      placed.map(({ image }) =>
        image.decode().then(
          () => true,
          () => false,
        ),
      ),
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    windowContext.drawWindow(window, 0, 0, columns * size, rows * size, "white");
    for (const [index, { url, image, x, y }] of placed.entries()) {
      const { data } = windowContext.getImageData(x, y, size, size);
      let painted = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) painted += 1;
      }
      const ok = decoded[index] === true && image.naturalWidth > 0 && image.naturalHeight > 0;
      let opaque = 0;
      if (ok) {
        alone.clearRect(0, 0, size, size);
        alone.drawImage(image, 0, 0, size, size);
        const own = alone.getImageData(0, 0, size, size).data;
        for (let i = 3; i < own.length; i += 4) if ((own[i] ?? 0) > 0) opaque += 1;
      }
      loads.push({ url, loads: ok, painted, opaque });
    }
  }
  board.remove();
  return loads;
}

/**
 * Draws SVG files as images in the browser window, `size` pixels square and
 * in colours of their own for what an icon takes from its surroundings, and
 * returns a hash of each drawing, its pixels after `pixels` where they are
 * wanted, or `blank`. Runs inside Firefox: only its source is sent, so it must
 * not use anything else from this module.
 */
export async function drawIcons(
  urls: string[],
  wantPixels: boolean[],
  size: number,
  markerProperty: string,
  blank: string,
  pixels: string,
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
      let drawing: string;
      if (data.every((value) => value === 255)) {
        drawing = blank;
      } else if (wantPixels[drawings.length]) {
        drawing = pixels + btoa(String.fromCharCode(...data.filter((_, i) => i % 4 !== 3)));
      } else {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
        drawing = Array.from(hash.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join(
          "",
        );
      }
      drawings.push(failed.has(url) ? "" : drawing);
    }
  }
  board.remove();
  return {
    novaEnabled: Services.prefs.getBoolPref("browser.nova.enabled"),
    restoreMarker: getComputedStyle(document.documentElement).getPropertyValue(markerProperty),
    drawings,
  };
}

/**
 * Gives a page the icon that `icon` holds, as if it had been visited. Runs
 * inside Firefox: only its source is sent, so it must not use anything else
 * from this module.
 */
export async function giveIcon(page: string, icon: string): Promise<void> {
  const { PlacesUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PlacesUtils.sys.mjs",
  ) as {
    PlacesUtils: {
      history: { insert(page: object): Promise<unknown> };
      favicons: { setFaviconForPage(page: unknown, icon: unknown, data: unknown): Promise<void> };
    };
  };
  await PlacesUtils.history.insert({ url: page, visits: [{ date: new Date() }] });
  await PlacesUtils.favicons.setFaviconForPage(
    Services.io.newURI(page),
    Services.io.newURI(`${page}icon.svg`),
    Services.io.newURI(icon),
  );
}

/**
 * Shows pieces of HTML in a web page, which Firefox runs in a process of its
 * own, and returns how each is drawn as `drawIcons` does; nothing for a
 * piece with an image that did not load. Throws if the page does not come or
 * is not in such a process. Runs inside Firefox: only its source is sent, so
 * it must not use anything else from this module.
 */
export async function drawInPage(
  pieces: string[],
  wantPixels: boolean[],
  size: number,
  blank: string,
  pixels: string,
): Promise<string[]> {
  const browser = (
    window as unknown as {
      gBrowser: {
        selectedBrowser: {
          readonly isRemoteBrowser: boolean;
          readonly contentTitle: string;
          readonly browsingContext: {
            readonly currentWindowGlobal: {
              drawSnapshot(rect: DOMRect, scale: number, background: string): Promise<ImageBitmap>;
            };
          };
          fixupAndLoadURIString(url: string, options: object): void;
        };
      };
    }
  ).gBrowser.selectedBrowser;
  const boxes = pieces.map((html, index) => `<div style="left: ${index * size}px">${html}</div>`);
  const page = `<!doctype html><meta charset="utf-8">
    <style>
      body { margin: 0; background: white }
      div { position: absolute; top: 0; width: ${size}px; height: ${size}px; overflow: hidden }
      i { float: left; width: 50%; height: 100% }
    </style>
    ${boxes.join("")}
    <script>
      addEventListener("load", () => {
        const failed = [...document.querySelectorAll("div")].flatMap((box, index) =>
          [...box.querySelectorAll("img")].every((image) => image.naturalWidth > 0) ? [] : [index]);
        document.title = "drawn " + failed.join(" ");
      });
    </script>`;
  browser.fixupAndLoadURIString(`data:text/html;base64,${btoa(page)}`, {
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  });
  for (let waited = 0; !browser.contentTitle.startsWith("drawn"); waited += 100) {
    if (waited >= 10_000) throw new Error("The web page did not load.");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!browser.isRemoteBrowser) throw new Error("The web page is not in a process of its own.");
  const failed = new Set(browser.contentTitle.split(" ").slice(1).filter(Boolean).map(Number));
  const width = pieces.length * size;
  const snapshot = await browser.browsingContext.currentWindowGlobal.drawSnapshot(
    new DOMRect(0, 0, width, size),
    1,
    "white",
  );
  const canvas = document.createElementNS(
    "http://www.w3.org/1999/xhtml",
    "canvas",
  ) as HTMLCanvasElement;
  canvas.width = width;
  canvas.height = size;
  const context = canvas.getContext("2d", {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D;
  context.drawImage(snapshot, 0, 0);
  const drawings: string[] = [];
  for (const index of pieces.keys()) {
    const { data } = context.getImageData(index * size, 0, size, size);
    let drawing: string;
    if (data.every((value) => value === 255)) {
      drawing = blank;
    } else if (wantPixels[index]) {
      drawing = pixels + btoa(String.fromCharCode(...data.filter((_, i) => i % 4 !== 3)));
    } else {
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      drawing = Array.from(hash.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
    }
    drawings.push(failed.has(index) ? "" : drawing);
  }
  return drawings;
}
