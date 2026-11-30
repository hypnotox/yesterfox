// The icons. Nova changes them inside their SVG files: a file that differs
// between the designs holds both drawings, as elements with the classes
// `proton` and `nova`, and shows one of them depending on the pref. Mozilla
// removes Proton's drawings from them, so the restore does not rely on any file
// still having one: it carries all of Proton's drawings itself, read from the
// reference build, and draws each on the file that the browser has, whatever
// is in it.

import { type IconNode, readArchives, urlsOf } from "../capture/icons.ts";
import type { Platform } from "../firefox/pins.ts";
import { withBrowser } from "../firefox/session.ts";
import type { RestorePart } from "../restore/restore.ts";

/** An SVG file of the reference build that asks for the Nova pref. */
export interface IconSource {
  readonly url: string;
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
const PAGE_ICON = "page-icon:";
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
      rules.push(documentRule(`url("${source.url}")`, "", places));
      // The same file, which is asked for as the icon of a page: only where
      // it is Firefox's own, which its Nova drawing says.
      if (source.url === DEFAULT_PAGE_ICON) {
        const [outline] = outlinesOf(drawingIn(source, "nova"));
        if (!outline) throw new Error("no outline in Nova's drawing");
        rules.push(
          documentRule(
            `url-prefix("${PAGE_ICON}")`,
            `svg|svg:has(svg|path[d="${outline}"]) `,
            places,
          ),
        );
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

function documentRule(where: string, under: string, places: readonly Place[]): string {
  const drawn = places.map(({ selector, shape }) => {
    const outline = shape.circle ?? { d: `path("${shape.outline}")` };
    const declarations = Object.entries({ ...shape.paint, ...outline });
    const block = declarations.map(([name, value]) => `${name}: ${value} !important;`).join(" ");
    return `  ${under}${selector} { all: unset !important; ${block} display: inline !important; }`;
  });
  return `@-moz-document ${where} {
  ${under}svg|g { all: unset !important; }
  ${under}svg|path, ${under}svg|*:not(svg|svg, svg|g, svg|path) { display: none !important; }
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
  const isFaint = ({ paint }: Shape) => Number(paint["fill-opacity"]) <= FAINT;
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
  return `M${match[1]} ${match[2]}${/^[-+.\d]/.test(rest) ? `l${rest}` : rest}`;
}

/**
 * The file as it would be if Mozilla removed Proton's drawing from it and left
 * nothing of the switch between the designs, as it has done with some.
 */
export function withoutProton(source: IconSource): string {
  const write = (node: IconNode): string => {
    const attributes = Object.entries(node.attributes)
      .filter(([name]) => name !== "class")
      .map(
        ([name, value]) =>
          ` ${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`,
      );
    return `<${node.tag}${attributes.join("")}>${node.children.map(write).join("")}</${node.tag}>`;
  };
  const children = source.root.children.flatMap((child) => {
    if (child.tag === "style" || child.attributes.class === "proton") return [];
    return child.attributes.class === "nova" && child.tag === "g" ? child.children : [child];
  });
  return write({ ...source.root, children });
}

/** Reads the files that ask for the Nova pref out of the given build's archives. */
export async function probeIcons(binary: string, platform: Platform): Promise<IconSource[]> {
  const state = { nova: false, density: "normal", scheme: "light" } as const;
  const archives = await withBrowser(binary, platform, state, (client) =>
    client.executeScript(readArchives, []),
  );
  return archives.flatMap((archive) => {
    const urlOf = urlsOf(archive);
    return archive.files.flatMap(({ path, root }) => (root ? [{ url: urlOf(path), root }] : []));
  });
}
