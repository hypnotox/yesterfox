import { BOX_NAMES, type Capture } from "../capture/model.ts";

/** One measurement of one element that is not the same in both captures. */
export interface Difference {
  /** The element's key. */
  readonly key: string;
  /** A CSS property name, or one of the box names such as `box.height`. */
  readonly name: string;
  readonly a: string;
  readonly b: string;
}

export interface Comparison {
  /** Keys of elements that only one of the captures contains. */
  readonly elementsOnlyInA: readonly string[];
  readonly elementsOnlyInB: readonly string[];
  /** Properties that only one of the captures recorded, and so were not compared. */
  readonly propertiesOnlyInA: readonly string[];
  readonly propertiesOnlyInB: readonly string[];
  readonly differences: readonly Difference[];
}

/**
 * Lists how two captures differ. Elements are matched by key, and properties
 * by name; what only one capture has is listed and not compared. A
 * pseudo-element has no box, so only its properties are compared.
 */
export function compareCaptures(a: Capture, b: Capture): Comparison {
  const indexInB = new Map(b.properties.map((name, index) => [name, index]));
  const common = a.properties.flatMap((name, inA) => {
    const inB = indexInB.get(name);
    return inB === undefined ? [] : [{ name, inA, inB }];
  });
  const namesInA = new Set(a.properties);
  const elementsOfB = new Map(b.elements.map((element) => [element.key, element]));

  const elementsOnlyInA: string[] = [];
  const differences: Difference[] = [];
  for (const inA of a.elements) {
    const inB = elementsOfB.get(inA.key);
    if (!inB) {
      elementsOnlyInA.push(inA.key);
      continue;
    }
    elementsOfB.delete(inA.key);
    BOX_NAMES.forEach((name, i) => {
      if (inA.box[i] !== inB.box[i]) {
        differences.push({ key: inA.key, name, a: String(inA.box[i]), b: String(inB.box[i]) });
      }
    });
    for (const property of common) {
      const valueA = a.values[inA.style[property.inA] as number] as string;
      const valueB = b.values[inB.style[property.inB] as number] as string;
      if (valueA !== valueB) {
        differences.push({ key: inA.key, name: property.name, a: valueA, b: valueB });
      }
    }
  }
  return {
    elementsOnlyInA,
    elementsOnlyInB: [...elementsOfB.keys()],
    propertiesOnlyInA: a.properties.filter((name) => !indexInB.has(name)),
    propertiesOnlyInB: b.properties.filter((name) => !namesInA.has(name)),
    differences,
  };
}

/**
 * The capture without the custom properties that only Yesterfox sets, such
 * as `--yesterfox-area`, so that a restore in parts compares with the whole
 * restore on what both set. The markers are in `state` and stay.
 */
export function withoutOwn(capture: Capture): Capture {
  const kept = capture.properties.flatMap((name, index) =>
    name.startsWith(OWN_PREFIX) ? [] : [index],
  );
  if (kept.length === capture.properties.length) return capture;
  return {
    ...capture,
    properties: kept.map((index) => capture.properties[index] as string),
    inherited: kept.map((index) => capture.inherited[index] as boolean),
    elements: capture.elements.map((element) => ({
      ...element,
      style: kept.map((index) => element.style[index] as number),
    })),
  };
}

const OWN_PREFIX = "--yesterfox-";

/** Whether the two captures recorded the same elements and properties with the same values. */
export function isEmpty(comparison: Comparison): boolean {
  return Object.values(comparison).every((list) => list.length === 0);
}

/** The first three of each kind of thing that the two captures differ in. */
export function describeComparison(noise: Comparison): string {
  const some = (what: string, all: readonly string[]) =>
    all.length === 0
      ? []
      : [
          `${what}${all.slice(0, 3).join("; ")}${all.length > 3 ? ` and ${all.length - 3} more` : ""}`,
        ];
  return `${[
    ...some("elements only the first has: ", noise.elementsOnlyInA),
    ...some("elements only the second has: ", noise.elementsOnlyInB),
    ...some("properties only the first has: ", noise.propertiesOnlyInA),
    ...some("properties only the second has: ", noise.propertiesOnlyInB),
    ...some(
      "",
      noise.differences.map((d) => `${d.key} ${d.name}: ${d.a} / ${d.b}`),
    ),
  ].join(". ")}.`;
}

/**
 * Leaves out differences that merely follow from another one, so that one
 * changed colour on the root does not count once for every element below it:
 *
 * - those in an inherited property whose two values are the same as on the
 *   element it inherits from, and
 * - those whose two values are the same as the element's own `color`
 *   difference, as border and outline colours are unless something sets them.
 *
 * The restore check judges these: what follows from a difference stands or
 * falls with it, so an accepted difference also takes the copies it passes
 * on, and only those with the same two values (`assessDirect`). `a` is the
 * first capture of the comparison.
 */
export function ownDifferences(comparison: Comparison, a: Capture): Difference[] {
  const inherited = new Set(a.properties.filter((_, index) => a.inherited[index]));
  const parentKey = new Map(
    a.elements.map((element) => [element.key, a.elements[element.parent]?.key]),
  );
  const id = (key: string, name: string, d: Difference) => `${key}\n${name}\n${d.a}\n${d.b}`;
  const all = new Set(comparison.differences.map((d) => id(d.key, d.name, d)));
  return comparison.differences.filter((d) => {
    const parent = parentKey.get(d.key);
    const isInherited =
      inherited.has(d.name) && parent !== undefined && all.has(id(parent, d.name, d));
    const followsTextColour = d.name !== "color" && all.has(id(d.key, "color", d));
    return !isInherited && !followsTextColour;
  });
}

/** How many elements a list of differences touches. */
export function countElements(differences: readonly Difference[]): number {
  return new Set(differences.map((d) => d.key)).size;
}

/** A group of same-tag siblings with positional keys whose size differs between two captures. */
export interface ResizedGroup {
  /** The key the group's keys start with, before `/tag:n`. */
  readonly parent: string;
  readonly tag: string;
  /**
   * The group's size in each capture: the last position held by one of its
   * positional keys. A sibling keyed by its id holds a position too.
   */
  readonly countA: number;
  readonly countB: number;
}

/** Keys that two captures of different builds both hold but that may name different elements. */
export interface Unpaired {
  readonly keys: ReadonlySet<string>;
  readonly groups: readonly ResizedGroup[];
  /** Keys made from an id whose element has another tag in each capture; they stay paired. */
  readonly retagged: readonly string[];
}

/**
 * Finds the keys that a comparison of two builds must not pair, because the
 * element each capture holds under the key may not be the same one. Keys
 * count positions among same-tag siblings, so an element that one build
 * inserts shifts the keys of the siblings after it. The hints tell them apart:
 *
 * - a positional key whose hints differ is unpaired;
 * - in a group of same-tag siblings whose size differs, every sibling is
 *   unpaired from the first position whose hints differ. Before that, a
 *   sibling stays paired only while no sibling at or after that position has
 *   its hint in either capture, since the insertion could otherwise be in front
 *   of it; with hints that are all alike, or only tag names, the whole group
 *   is unpaired;
 * - every key inside an unpaired one, through `/` or `>>`, is unpaired too,
 *   and so is the key of each of its pseudo-elements, through `::`.
 *
 * A key made from an id is never unpaired by its own hint: Firefox gave both
 * elements that id. Only the keys both captures hold are listed.
 *
 * A build's own version in a hint, as in a link to its support pages, is no
 * part of it. Where the hints differ otherwise but name the same element, as
 * when one design labels a header with another l10n id than the other,
 * `mayPair`, asked with the key and both hints, keeps the key paired.
 */
export function unpairedAcrossBuilds(
  a: Capture,
  b: Capture,
  mayPair: (key: string, hintA: string, hintB: string) => boolean = () => false,
): Unpaired {
  const hintsA = hintsByKey(a);
  const hintsB = hintsByKey(b);
  for (const [key, hintB] of hintsB) {
    const hintA = hintsA.get(key);
    if (hintA !== undefined && hintA !== hintB && mayPair(key, hintA, hintB)) {
      hintsB.set(key, hintA);
    }
  }

  const roots = new Set<string>();
  const retagged: string[] = [];
  for (const [key, hintA] of hintsA) {
    const hintB = hintsB.get(key);
    if (hintB === undefined || hintB === hintA) continue;
    if (positionOf(key)) roots.add(key);
    else if (tagOfHint(hintA) !== tagOfHint(hintB)) retagged.push(key);
  }

  const groupsA = siblingGroups(hintsA);
  const groupsB = siblingGroups(hintsB);
  const groups: ResizedGroup[] = [];
  for (const [id, inA] of groupsA) {
    const inB = groupsB.get(id);
    if (!inB || inA.hints.length === inB.hints.length) continue;
    groups.push({
      parent: inA.parent,
      tag: inA.tag,
      countA: inA.hints.length,
      countB: inB.hints.length,
    });
    const longest = Math.max(inA.hints.length, inB.hints.length);
    for (let index = firstUnpaired(inA.hints, inB.hints); index < longest; index++) {
      roots.add(`${inA.parent}/${inA.tag}:${index + 1}`);
    }
  }

  const keys = new Set([...hintsA.keys()].filter((key) => hintsB.has(key) && isInside(key, roots)));
  return { keys, groups, retagged };
}

function hintsByKey(capture: Capture): Map<string, string> {
  const version = capture.firefox.version;
  return new Map(
    capture.elements.map((element) => [
      element.key,
      (capture.values[element.hint] as string).replaceAll(version, "<version>"),
    ]),
  );
}

// `parent/tag:n`; a tag holds none of `/`, `#` and `>`, which an id may.
const POSITIONAL = /^(.*)\/([^/#>]+):(\d+)$/;

function positionOf(key: string): { parent: string; tag: string; position: number } | undefined {
  const match = POSITIONAL.exec(key);
  if (!match) return undefined;
  const [, parent = "", tag = "", position = ""] = match;
  return { parent, tag, position: Number(position) };
}

function tagOfHint(hint: string): string {
  return hint.split("[", 1)[0] as string;
}

/**
 * Same-tag siblings with positional keys, with the hint at each position.
 * A position without one is held by a sibling keyed by its id.
 */
interface SiblingGroup {
  readonly parent: string;
  readonly tag: string;
  readonly hints: (string | undefined)[];
}

/** The positional keys of one capture, grouped by parent and tag. */
function siblingGroups(hints: ReadonlyMap<string, string>): Map<string, SiblingGroup> {
  const groups = new Map<string, SiblingGroup>();
  for (const [key, hint] of hints) {
    const at = positionOf(key);
    if (!at) continue;
    const id = `${at.parent}\n${at.tag}`;
    const group: SiblingGroup = groups.get(id) ?? { parent: at.parent, tag: at.tag, hints: [] };
    groups.set(id, group);
    while (group.hints.length < at.position) group.hints.push(undefined);
    group.hints[at.position - 1] = hint;
  }
  return groups;
}

/** The index from which a group whose size differs is unpaired: see `unpairedAcrossBuilds`. */
function firstUnpaired(
  a: readonly (string | undefined)[],
  b: readonly (string | undefined)[],
): number {
  const shorter = Math.min(a.length, b.length);
  let first = 0;
  while (first < shorter && a[first] === b[first]) first++;
  const later = new Set([...a.slice(first), ...b.slice(first)]);
  while (first > 0 && later.has(a[first - 1])) first--;
  return first;
}

/** Whether a key is one of `roots` or inside one of them, through `/`, `>>` or `::`. */
function isInside(key: string, roots: ReadonlySet<string>): boolean {
  if (roots.has(key)) return true;
  for (let index = 1; index < key.length; index++) {
    const step = key[index] === "/" || key.startsWith(">>", index) || key.startsWith("::", index);
    if (step && roots.has(key.slice(0, index))) return true;
  }
  return false;
}
