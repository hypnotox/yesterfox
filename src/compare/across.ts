// Comparing a capture of the reference build with one of a target build.
// Besides what the UI does, the two builds differ in how they name some of
// the same things, and in where some elements sit; a comparison across them
// leaves out what is known to be the same thing under another name, and
// never pairs keys that may name different elements.

import type { Capture } from "../capture/model.ts";
import {
  type Comparison,
  compareCaptures,
  type Difference,
  type Unpaired,
  unpairedAcrossBuilds,
} from "./compare.ts";
import type { Wrapped } from "./wrapped.ts";

// A URL as Firefox serializes it in a computed value.
const URL_IN_VALUE = /url\("([^"]*)"\)/g;

/** Why a known change is one, for whoever reads the table. */
export interface Grounds {
  /** Exact pinned versions of the target build that the change applies to, such as `162.0`. */
  readonly versions: readonly string[];
  readonly reason: string;
  /** Where it was measured or what causes it: a report artifact, or a file and line. */
  readonly evidence: string;
}

/** A computed keyword that the target build spells otherwise: the same value under a new name. */
export interface ValueRename extends Grounds {
  /** The property, as the reference build names it. */
  readonly name: string;
  readonly reference: string;
  readonly target: string;
}

/** A property that the target build names otherwise. */
export interface PropertyChange extends Grounds {
  readonly reference: string;
  readonly target: string;
}

/** A key whose hints differ between the builds although it names the same element. */
export interface MayPair extends Grounds {
  readonly key: string;
  /** The element's hint in each build, with the build's own version left out. */
  readonly reference: string;
  readonly target: string;
}

/** What is known to be the same thing under another name in a target build. */
export interface Known {
  readonly values: readonly ValueRename[];
  readonly properties: readonly PropertyChange[];
  readonly mayPair: readonly MayPair[];
  /** Elements the target wraps in another, which takes their key (`rekeyWrapped`). */
  readonly wrapped: readonly Wrapped[];
}

/** A URL of the target build that holds what another URL holds in the reference build. */
export interface MovedUrl {
  readonly target: string;
  readonly reference: string;
}

/** Which known changes and moved URLs a comparison left something out by, each once. */
export interface Used {
  readonly values: readonly ValueRename[];
  readonly properties: readonly PropertyChange[];
  readonly mayPair: readonly MayPair[];
  readonly movedUrls: readonly MovedUrl[];
  /** Rows of `Known.wrapped` that keyed an element (`rekeyWrapped`) or left a difference out. */
  readonly wrapped?: readonly Wrapped[];
}

export interface AcrossBuilds {
  /** The comparison, with what `known` and the moved URLs account for left out. */
  readonly comparison: Comparison;
  /**
   * Keys both builds hold that may name different elements. They are in
   * both only-lists of the comparison as well, and nothing is compared on
   * them.
   */
  readonly unpaired: Unpaired;
  readonly used: Used;
}

/** The rows of a table that apply to a target build's version. */
export function inEffect<Row extends Grounds>(rows: readonly Row[], version: string): Row[] {
  return rows.filter((row) => row.versions.includes(version));
}

/**
 * Compares a capture of the reference build with one of the target build,
 * as `compareCaptures` does, apart from what `known` says for the target's
 * version and what `movedUrls` holds:
 *
 * - a property the target names otherwise is compared under the reference
 *   build's name, where only the reference build records the old name and
 *   only the target the new one;
 * - keys that may name different elements (`unpairedAcrossBuilds`, with
 *   `known.mayPair`) are listed as only in each capture and not compared;
 * - a difference that is exactly a known keyword rename is left out;
 * - on a wrapper (`rekeyWrapped`), a difference in a property that its row
 *   names as given by the kind of element is left out, unless either value
 *   is `none`;
 * - a difference that goes away once each URL of the target in `movedUrls`
 *   is read as its URL in the reference build is left out. Give only the
 *   pairs where the target's URL is known to load what the reference
 *   build's did.
 *
 * Differences keep both captures' values as they are. A target URL given
 * as moved from two places throws.
 */
export function compareAcrossBuilds(
  reference: Capture,
  target: Capture,
  known: Known,
  movedUrls: readonly MovedUrl[],
): AcrossBuilds {
  const version = target.firefox.version;
  const movedFrom = new Map<string, MovedUrl>();
  for (const moved of movedUrls) {
    if (movedFrom.has(moved.target)) {
      throw new Error(`${moved.target} is given as moved more than once`);
    }
    movedFrom.set(moved.target, moved);
  }
  const used = {
    values: new Set<ValueRename>(),
    properties: new Set<PropertyChange>(),
    mayPair: new Set<MayPair>(),
    movedUrls: new Set<MovedUrl>(),
    wrapped: new Set<Wrapped>(),
  };

  const recordedByReference = new Set(reference.properties);
  const recordedByTarget = new Set(target.properties);
  const renamed = new Map<string, string>();
  for (const change of inEffect(known.properties, version)) {
    const renames =
      recordedByReference.has(change.reference) &&
      !recordedByReference.has(change.target) &&
      recordedByTarget.has(change.target) &&
      !recordedByTarget.has(change.reference);
    if (!renames) continue;
    renamed.set(change.target, change.reference);
    used.properties.add(change);
  }
  const targetAsReference = {
    ...target,
    properties: target.properties.map((name) => renamed.get(name) ?? name),
  };

  const mayPair = inEffect(known.mayPair, version);
  const unpaired = unpairedAcrossBuilds(reference, target, (key, hintA, hintB) => {
    const row = mayPair.find((r) => r.key === key && r.reference === hintA && r.target === hintB);
    if (row) used.mayPair.add(row);
    return row !== undefined;
  });

  const comparison = compareCaptures(reference, targetAsReference);
  // What a wrapper differs in from the element it stands for by its kind alone.
  const wrappedRows = inEffect(known.wrapped, version);
  const wrappers = new Set(
    target.elements.filter((element) => element.wrapper).map((element) => element.key),
  );
  // Not where either is `none`: an element hidden, or one that clips
  // nothing, is the stylesheets' doing, not the kind's.
  const isKind = (d: Difference) => {
    if (!wrappers.has(d.key) || d.a === "none" || d.b === "none") return false;
    const row = wrappedRows.find((r) => r.kindProperties.includes(d.name));
    if (row) used.wrapped.add(row);
    return row !== undefined;
  };
  const onlyIn = (capture: Capture, only: readonly string[]) => {
    const listed = new Set(only);
    return capture.elements
      .map((element) => element.key)
      .filter((key) => listed.has(key) || unpaired.keys.has(key));
  };

  const values = inEffect(known.values, version);
  const isRename = (d: Difference) => {
    const row = values.find((r) => r.name === d.name && r.reference === d.a && r.target === d.b);
    if (row) used.values.add(row);
    return row !== undefined;
  };
  const isMove = (d: Difference) => {
    const moves: MovedUrl[] = [];
    const asReference = d.b.replace(URL_IN_VALUE, (whole, url: string) => {
      const moved = movedFrom.get(url);
      if (moved === undefined) return whole;
      moves.push(moved);
      return `url("${moved.reference}")`;
    });
    if (moves.length === 0 || asReference !== d.a) return false;
    for (const moved of moves) used.movedUrls.add(moved);
    return true;
  };

  return {
    comparison: {
      elementsOnlyInA: onlyIn(reference, comparison.elementsOnlyInA),
      elementsOnlyInB: onlyIn(target, comparison.elementsOnlyInB),
      propertiesOnlyInA: comparison.propertiesOnlyInA,
      propertiesOnlyInB: comparison.propertiesOnlyInB,
      differences: comparison.differences.filter(
        (d) => !unpaired.keys.has(d.key) && !isRename(d) && !isMove(d) && !isKind(d),
      ),
    },
    unpaired,
    used: {
      values: [...used.values],
      properties: [...used.properties],
      mayPair: [...used.mayPair],
      movedUrls: [...used.movedUrls],
      wrapped: [...used.wrapped],
    },
  };
}
