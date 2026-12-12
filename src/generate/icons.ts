// The icons. Nova changes them inside their SVG files: a file that differs
// between the designs holds both drawings, as elements with the classes
// `proton` and `nova`, and shows one of them depending on the pref. Mozilla
// removes Proton's drawings from them, so the restore does not rely on any file
// still having one: it carries all of Proton's drawings itself, read from the
// reference build, and draws each on the file that the browser has, whatever
// is in it.

import {
  findUrls,
  type IconNode,
  readArchives,
  readSvgTexts,
  type SvgFile,
  svgFilesOf,
  urlsOf,
} from "../capture/icons.ts";
import type { BuildPin, Platform } from "../firefox/pins.ts";
import { withBrowser } from "../firefox/session.ts";
import type { RestorePart } from "../restore/restore.ts";
import { URL_IN_VALUE } from "./align.ts";
import { expectBuild } from "./sheets.ts";

/** An SVG file of the reference build that asks for the Nova pref. */
export interface IconSource {
  readonly url: string;
  /** Other URLs by which the build's own files ask for it. */
  readonly otherUrls: readonly string[];
  /** Its root element. */
  readonly root: IconNode;
}

/** What is drawn in one paint: an outline and how it is painted. */
interface Shape {
  readonly outline: string;
  readonly paint: Readonly<Record<string, string>>;
  /** Where it is one circle: what a circle element needs in place of the outline. */
  readonly circle?: Readonly<Record<"cx" | "cy" | "r", string>>;
}

/** An element of the file that a shape is drawn on, as a selector. */
interface Place {
  readonly selector: string;
  readonly shape: Shape;
}

export interface IconRestore {
  readonly part: RestorePart;
  readonly report: {
    /** Icons that are redrawn, and the number of elements it takes. */
    readonly redrawn: Readonly<Record<string, number>>;
    /** Icons that Nova's file offers too few elements for, or that hold what is not modelled, with why. */
    readonly notRedrawn: Readonly<Record<string, string>>;
    /** Icons of which something faint is left out for lack of elements. */
    readonly faintLeftOut: readonly string[];
  };
}

// What a drawing inherits, with what holds where nothing is said. Everything
// is stated, so that nothing is taken from the file it is drawn on.
const INHERITED: Readonly<Record<string, string>> = {
  fill: "black",
  "fill-opacity": "1",
  "fill-rule": "nonzero",
  stroke: "none",
  "stroke-width": "1",
  "stroke-opacity": "1",
  "stroke-linecap": "butt",
  "stroke-linejoin": "miter",
  "stroke-miterlimit": "4",
};
const IGNORED = new Set(["class", "id", "clip-rule", "xmlns", "viewBox", "width", "height"]);
const GEOMETRY: Readonly<Record<string, readonly string[]>> = {
  path: ["d"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
};

const SCALE = /^scale\([-.\d]+\)$/;

/** The URL by which a page's icon is asked for; Firefox's default one for a page without. */
const PAGE_ICON = 'url-prefix("page-icon:")';
const DEFAULT_PAGE_ICON = "chrome://global/skin/icons/defaultFavicon.svg";

/** Draws every icon of the reference build that differs in Nova as Proton has it. */
export function deriveIconRestore(sources: readonly IconSource[]): IconRestore {
  const redrawn: Record<string, number> = {};
  const notRedrawn: Record<string, string> = {};
  const faintLeftOut: string[] = [];
  const rules: string[] = [];
  for (const source of sources) {
    try {
      const all = mergeShapes(shapesOf(source));
      const places = placesFor(source, all);
      const shapes = places.map((place) => place.shape);
      if (shapes.length < all.length) faintLeftOut.push(source.url);
      // A URL may have a fragment or a query behind it.
      const urls = [source.url, ...source.otherUrls].map((url) => `url-prefix("${url}")`);
      rules.push(`@-moz-document ${urls.join(", ")} {\n${fileRule("", places)}\n}`);
      // That scheme also gives the icons of sites: only where the file is
      // Firefox's own, which its Nova drawing says. A rule for all files by
      // what is in them would be tried on every image.
      if (source.url === DEFAULT_PAGE_ICON) {
        rules.push(`@-moz-document ${PAGE_ICON} {\n${fileRule(holdsNova(source), places)}\n}`);
      }
      redrawn[source.url] = shapes.length;
    } catch (error) {
      notRedrawn[source.url] = (error as Error).message;
    }
  }
  return {
    part: {
      namespaces: { svg: "http://www.w3.org/2000/svg" },
      layers: [],
      css: rules.join("\n"),
    },
    report: { redrawn, notRedrawn, faintLeftOut },
  };
}

// The first path of a file in document order: none comes before it, nor is it
// inside anything that one comes before, nor in what is not drawn.
const HOLDS_PATH = ":is(svg|path, svg|g:has(svg|path))";
const FIRST_PATH = `svg|path:not(${HOLDS_PATH} ~ svg|*, ${HOLDS_PATH} ~ svg|* svg|*, svg|defs svg|*, svg|clipPath svg|*, svg|mask svg|*)`;

/** The path at the given place among the first and its siblings; 1 is the first. */
function pathAt(place: number): string {
  return place === 1 ? FIRST_PATH : `${FIRST_PATH} ~ svg|path:nth-child(${place} of svg|path)`;
}

export function nameOf(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1);
}

/** What a file that holds Nova's drawing is recognised by, as a condition on its root. */
function holdsNova(source: IconSource): string {
  const outlines = outlinesOf(drawingIn(source, "nova"));
  if (outlines.length === 0 || outlines.some((outline) => !/^[-+.,\w\s]+$/.test(outline))) {
    throw new Error("no plain outline in Nova's drawing");
  }
  return outlines.map((outline) => `:has(svg|path[d="${outline}"])`).join("");
}

/** The rules that draw a file anew, for the root of its document and what else has to hold there. */
function fileRule(holds: string, places: readonly Place[]): string {
  const drawn = places.map(({ selector, shape }) => {
    const outline = shape.circle ?? { d: `path("${shape.outline}")` };
    const declarations = Object.entries({ ...shape.paint, ...outline });
    const block = declarations.map(([name, value]) => `${name}: ${value} !important;`).join(" ");
    return `  ${selector} { all: unset !important; ${block} display: inline !important; }`;
  });
  return `svg|svg:root${holds} {
  svg|g { all: unset !important; }
  svg|path, svg|*:not(svg|svg, svg|g, svg|path) { display: none !important; }
${drawn.join("\n")}
}`;
}

// The first circle of a file, as the first path is found.
const HOLDS_CIRCLE = ":is(svg|circle, svg|g:has(svg|circle))";
const FIRST_CIRCLE = `svg|circle:not(${HOLDS_CIRCLE} ~ svg|*, ${HOLDS_CIRCLE} ~ svg|* svg|*, svg|defs svg|*, svg|clipPath svg|*, svg|mask svg|*)`;

// What is not missed where a file has too few elements for it.
const FAINT = 0.1;

/**
 * Which elements of the file the shapes are drawn on, if Proton's drawing
 * were gone: paths that stand beside each other, and for a circle below them
 * a circle. Faint shapes are left out if there is no room otherwise.
 */
function placesFor(source: IconSource, all: readonly Shape[]): Place[] {
  const nova = drawingIn(source, "nova");
  const children = nova.tag === "g" ? nova.children : [nova];
  const paths = children.filter((child) => child.tag === "path").length;
  const isFaint = ({ paint }: Shape) =>
    paint.stroke === "none" && Number(paint["fill-opacity"]) <= FAINT;
  const shapes = all.length > paths ? all.filter((shape) => !isFaint(shape)) : all;
  const [first, ...rest] = shapes;
  const circle = first?.circle && children[0]?.tag === "circle" ? first : undefined;
  const onPaths = circle && shapes.length > paths ? rest : shapes;
  if (onPaths.length > paths) {
    throw new Error(
      `${onPaths.length} paints, and ${paths} paths beside each other in Nova's drawing`,
    );
  }
  return [
    ...(onPaths === rest && circle ? [{ selector: FIRST_CIRCLE, shape: circle }] : []),
    ...onPaths.map((shape, index) => ({
      selector: pathAt(index + 1),
      shape: { outline: shape.outline, paint: shape.paint },
    })),
  ];
}

function drawingIn(source: IconSource, design: "proton" | "nova"): IconNode {
  const found = source.root.children.filter((node) => node.attributes.class === design);
  if (found.length !== 1) throw new Error(`${found.length} drawings of class ${design}`);
  return found[0] as IconNode;
}

/** What Proton's drawing in a file consists of, in order. */
function shapesOf(source: IconSource): Shape[] {
  const drawing = drawingIn(source, "proton");
  for (const name of Object.keys(source.root.attributes)) {
    if (!(name in INHERITED) && !IGNORED.has(name)) throw new Error(`the attribute ${name} of svg`);
  }
  return flatten(drawing, source.root.attributes, clipsOf(source.root));
}

function flatten(
  node: IconNode,
  inheritedFrom: Readonly<Record<string, string>>,
  clips: ReadonlyMap<string, IconNode>,
): Shape[] {
  const own = { ...inheritedFrom, ...node.attributes };
  for (const name of Object.keys(node.attributes)) {
    const known = [...Object.keys(INHERITED), ...IGNORED, ...(GEOMETRY[node.tag] ?? [])];
    if (known.includes(name)) continue;
    if (name === "clip-path" && isWholeClip(node.attributes[name] ?? "", clips)) continue;
    if (name === "opacity" && node.tag !== "g") continue;
    if (name === "transform" && SCALE.test(node.attributes[name] ?? "")) {
      if (inheritedFrom.transform) throw new Error("a scale within a scale");
      continue;
    }
    throw new Error(`the attribute ${name} of ${node.tag}`);
  }
  if (node.tag === "g") {
    return node.children.flatMap((child) =>
      child.tag === "defs" ? [] : flatten(child, own, clips),
    );
  }
  if (!GEOMETRY[node.tag]) throw new Error(`the element ${node.tag}`);
  const paint: Record<string, string> = {};
  for (const [name, initial] of Object.entries(INHERITED)) paint[name] = own[name] ?? initial;
  if (node.attributes.opacity) paint.opacity = node.attributes.opacity;
  if (own.transform) Object.assign(paint, { transform: own.transform, "transform-origin": "0 0" });
  const { cx = "0", cy = "0", r = "0" } = node.attributes;
  const circle = { cx: `${cx}px`, cy: `${cy}px`, r: `${r}px` };
  return [{ outline: outlineOf(node), paint, ...(node.tag === "circle" ? { circle } : {}) }];
}

function clipsOf(root: IconNode): ReadonlyMap<string, IconNode> {
  const clips = new Map<string, IconNode>();
  const walk = (node: IconNode) => {
    if (node.tag === "clipPath" && node.attributes.id) clips.set(node.attributes.id, node);
    node.children.forEach(walk);
  };
  walk(root);
  return clips;
}

/** Whether a clip is one that an exporter puts around the whole icon. */
function isWholeClip(value: string, clips: ReadonlyMap<string, IconNode>): boolean {
  const clip = clips.get(/^url\(#(.+)\)$/.exec(value)?.[1] ?? "");
  const only = clip?.children.length === 1 ? clip.children[0] : undefined;
  if (only?.tag === "path") return /^\s*M0 0h(\d+)v\1H0z?\s*$/.test(only.attributes.d ?? "");
  if (only?.tag !== "rect") return false;
  return ["width", "height"].every((side) => Number(only.attributes[side]) >= 16);
}

/** Joins neighbouring shapes that are painted alike, since a path can hold several outlines. */
function mergeShapes(shapes: readonly Shape[]): Shape[] {
  const merged: Shape[] = [];
  for (const shape of shapes) {
    const last = merged.at(-1);
    if (last && JSON.stringify(last.paint) === JSON.stringify(shape.paint)) {
      merged[merged.length - 1] = {
        paint: last.paint,
        outline: `${last.outline} ${shape.outline}`,
      };
    } else {
      merged.push(shape);
    }
  }
  return merged;
}

function outlinesOf(node: IconNode): string[] {
  if (node.tag === "path") return [node.attributes.d ?? ""];
  return node.children.flatMap(outlinesOf);
}

function number(node: IconNode, name: string, otherwise = 0): number {
  return Number(node.attributes[name] ?? otherwise);
}

/** The outline of an element as path data that can follow another outline. */
export function outlineOf(node: IconNode): string {
  if (node.tag === "path") return startAbsolute(node.attributes.d ?? "");
  if (node.tag === "rect") {
    const [x, y, w, h] = ["x", "y", "width", "height"].map((name) => number(node, name)) as [
      number,
      number,
      number,
      number,
    ];
    const rx = number(node, "rx", number(node, "ry"));
    const ry = number(node, "ry", number(node, "rx"));
    if (rx === 0 || ry === 0) return `M${x} ${y}h${w}v${h}h${-w}z`;
    const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
    return `M${x + rx} ${y}h${w - 2 * rx}${arc(rx, ry)}v${h - 2 * ry}${arc(-rx, ry)}h${-(w - 2 * rx)}${arc(-rx, -ry)}v${-(h - 2 * ry)}${arc(rx, -ry)}z`;
  }
  const rx = number(node, node.tag === "circle" ? "r" : "rx");
  const ry = number(node, node.tag === "circle" ? "r" : "ry");
  const arc = (dx: number) => `a${rx} ${ry} 0 1 0 ${dx} 0`;
  return `M${number(node, "cx") - rx} ${number(node, "cy")}${arc(2 * rx)}${arc(-2 * rx)}z`;
}

/** A path that begins with a relative move, which is relative to the last outline once joined to it. */
function startAbsolute(data: string): string {
  const text = data.trim();
  if (text[0] !== "m") return text;
  const numeral = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?";
  const match = new RegExp(`^m\\s*(${numeral})[\\s,]*(${numeral})([\\s\\S]*)$`).exec(text);
  if (!match) throw new Error("a path that does not begin with a move");
  const rest = (match[3] ?? "").trim();
  const line = /^,?\s*([-+.\d][\s\S]*)$/.exec(rest)?.[1];
  return `M${match[1]} ${match[2]}${line ? `l${line}` : rest}`;
}

/** An icon source as the reference build has it: where it is, and a hash of its bytes. */
export interface ProbedIcon extends IconSource {
  /** The URL that its archive's root has. */
  readonly archive: string;
  /** Its path in the archive. */
  readonly path: string;
  /** The SHA-256 of its bytes, in hex. */
  readonly sha256: string;
}

/** What the reference build was asked about its icons. */
export interface IconProbe {
  /** The files that ask for the Nova pref. */
  readonly sources: readonly ProbedIcon[];
  /** Every SVG file of the build. */
  readonly files: readonly SvgFile[];
}

/**
 * Reads the files that ask for the Nova pref out of the given build's
 * archives, with every URL that the files of the build name them by, and
 * where every SVG file of the build is. Throws if the browser is not the
 * pinned version with Proton showing.
 */
export async function probeIcons(
  binary: string,
  platform: Platform,
  pin: BuildPin,
): Promise<IconProbe> {
  const state = { nova: false, density: "normal", scheme: "light" } as const;
  return withBrowser(binary, platform, state, async (client) => {
    await expectBuild(client, pin, state.nova);
    const archives = await client.executeScript(readArchives, []);
    const files = svgFilesOf(await client.executeScript(readSvgTexts, []));
    const byPlace = new Map(files.map((file) => [file.archive + file.path, file]));
    const asksNova = archives.flatMap((archive) => {
      const urlOf = urlsOf(archive);
      return archive.files.flatMap(({ path, root }) => {
        const file = byPlace.get(archive.root + path);
        if (!root) return [];
        if (!file) throw new Error(`No text was read of ${archive.root}${path}.`);
        return [{ url: urlOf(path), archive: archive.root, path, sha256: file.sha256, root }];
      });
    });
    const named = await client.executeScript(findUrls, [
      asksNova.map((icon) => icon.archive + icon.path),
    ]);
    const sources = asksNova.map((icon, index) => ({
      ...icon,
      otherUrls: (named[index] ?? []).filter((other) => other !== icon.url),
    }));
    return { sources, files };
  });
}

/** Where the target has a file of the reference build that asks for the Nova pref. */
export interface LocatedIcon {
  /** The file's URL in the reference build. */
  readonly url: string;
  /** Found at the same place in the same archive, or elsewhere with the same bytes. */
  readonly by: "path" | "text";
  /** The URLs by which the target asks for it, the one its archive gives it first. */
  readonly urls: readonly string[];
}

/** What a target build has of the reference build's icons, and what it has besides. */
export interface TargetIcons {
  readonly version: string;
  /** The icon sources found in the target, in their order. */
  readonly located: readonly LocatedIcon[];
  /** The icon sources not found, with why. */
  readonly notLocated: readonly { readonly url: string; readonly why: string }[];
  /** URLs of the target's files that ask for the Nova pref. */
  readonly asksNova: readonly string[];
  /** The target's files that the reference build has neither at their place nor with their bytes. */
  readonly added: readonly { readonly url: string; readonly unsteady: boolean }[];
  /** URLs of the reference build's files that the target has neither at their place nor with their bytes. */
  readonly gone: readonly string[];
}

/** Where the target's files are that the reference build's icons are, before asking for their URLs. */
export function locate(
  sources: readonly ProbedIcon[],
  reference: readonly SvgFile[],
  target: readonly SvgFile[],
): {
  located: { url: string; by: LocatedIcon["by"]; file: SvgFile }[];
  notLocated: TargetIcons["notLocated"];
  asksNova: string[];
  added: TargetIcons["added"];
  gone: string[];
} {
  const placeOf = (file: { archive: string; path: string }) => file.archive + file.path;
  const atPlace = new Map(target.map((file) => [placeOf(file), file]));
  const withBytes = Map.groupBy(target, (file) => file.sha256);
  const located: { url: string; by: LocatedIcon["by"]; file: SvgFile }[] = [];
  const notLocated: { url: string; why: string }[] = [];
  for (const source of sources) {
    const there = atPlace.get(placeOf(source));
    if (there) {
      located.push({ url: source.url, by: "path", file: there });
      continue;
    }
    const alike = withBytes.get(source.sha256) ?? [];
    const [only] = alike;
    if (only && alike.length === 1) {
      located.push({ url: source.url, by: "text", file: only });
      continue;
    }
    const why =
      alike.length === 0
        ? `no file at ${placeOf(source)} and none with its bytes`
        : `no file at ${placeOf(source)}, and ${alike.length} with its bytes: ${alike.map((file) => file.url).join(", ")}`;
    notLocated.push({ url: source.url, why });
  }
  const places = new Set(reference.map(placeOf));
  const hashes = new Set(reference.map((file) => file.sha256));
  return {
    located,
    notLocated,
    gone: reference
      .filter((file) => !atPlace.has(placeOf(file)) && !withBytes.has(file.sha256))
      .map((file) => file.url),
    asksNova: target.filter((file) => file.asksNova).map((file) => file.url),
    added: target
      .filter((file) => !places.has(placeOf(file)) && !hashes.has(file.sha256))
      .map(({ url, unsteady }) => ({ url, unsteady })),
  };
}

/**
 * Finds the reference build's icons in a target build: each at the same place
 * in the same archive, or else the one file with the same bytes, with every
 * URL by which the target's files name it. Throws if the browser is not the
 * pinned target with Nova on.
 */
export async function locateIcons(
  binary: string,
  platform: Platform,
  pin: BuildPin,
  reference: IconProbe,
): Promise<TargetIcons> {
  const state = { nova: true, density: "normal", scheme: "light" } as const;
  return withBrowser(binary, platform, state, async (client) => {
    await expectBuild(client, pin, state.nova);
    const target = svgFilesOf(await client.executeScript(readSvgTexts, []));
    const found = locate(reference.sources, reference.files, target);
    const named = await client.executeScript(findUrls, [
      found.located.map(({ file }) => file.archive + file.path),
    ]);
    const located = found.located.map(({ url, by, file }, index) => ({
      url,
      by,
      urls: [file.url, ...(named[index] ?? []).filter((other) => other !== file.url)],
    }));
    return { version: pin.version, ...found, located };
  });
}

/**
 * The icon sources with the URLs of the target added to those of the reference
 * build, so that one restore serves both. An icon the target no longer has at
 * all (`gone`) is left out: there is no file to draw it on, and the target's
 * own rules for its elements are kept (`alignBuilds`). Refuses an icon that
 * the target was not found to have otherwise, such as one whose bytes it has
 * in several files, since the restore would leave it Nova's there.
 */
export function withTargetUrls(sources: readonly IconSource[], target: TargetIcons): IconSource[] {
  const gone = new Set(target.gone);
  const notLocated = target.notLocated.filter(({ url }) => !gone.has(url));
  if (notLocated.length > 0) {
    const which = notLocated.map(({ url, why }) => `${url} (${why})`).join("; ");
    throw new Error(`Icons that Firefox ${target.version} was not found to have: ${which}.`);
  }
  const targetUrls = new Map(target.located.map((icon) => [icon.url, icon.urls]));
  return sources
    .filter((source) => !gone.has(source.url))
    .map((source) => {
      const theirs = targetUrls.get(source.url);
      if (!theirs)
        throw new Error(`${source.url} was not looked for in Firefox ${target.version}.`);
      const otherUrls = [...new Set([...source.otherUrls, ...theirs])];
      return { ...source, otherUrls: otherUrls.filter((url) => url !== source.url) };
    });
}

/**
 * For each of the reference build's icons that the target has under another
 * URL, having moved it with the same bytes, the URL by which the target has
 * it: the first of its URLs that the target's stylesheets name, or else the
 * one its archive gives it. `targetTexts` holds the source text of each of
 * the target's stylesheets by the sheet's URL, against which a relative URL
 * in it is read.
 */
export function urlAliases(
  located: readonly LocatedIcon[],
  targetTexts: Readonly<Record<string, string>>,
): Map<string, string> {
  const named = new Set(
    Object.entries(targetTexts).flatMap(([sheet, text]) =>
      // A sheet without a URL of its own has a made-up name.
      [...text.matchAll(URL_IN_VALUE)].map(
        ({ 2: url = "" }) => (URL.parse(url, sheet) ?? URL.parse(url))?.href,
      ),
    ),
  );
  const aliases = new Map<string, string>();
  for (const { url, by, urls } of located) {
    const [first] = urls;
    if (by !== "text" || first === undefined) continue;
    const alias = urls.find((each) => named.has(each)) ?? first;
    if (alias !== url) aliases.set(url, alias);
  }
  return aliases;
}
