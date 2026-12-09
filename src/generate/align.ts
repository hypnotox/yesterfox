// Lines up what a target build applies with what Proton declares in the
// reference build, declaration by declaration, so that the restore for the
// target knows what to undo there, what to state again from the reference
// build, and what the target has of its own.
//
// Proton is the reference build's declarations that hold with the Nova pref
// off. What the target applies is its declarations that hold with the pref
// on, since a target locks Nova on. Two declarations are twins if they stand
// in the same tree and layer, under the same selector and the same
// further conditions, each reduced for its own design, with the same
// property, importance and value. The sheet's URL is left out, so that a
// declaration that moved to another sheet is still the same, and a URL in a
// value that the target has under another name is read as the target's.

import { type Declared, reduceWrappers } from "./declarations.ts";

/** What a declaration that the target applies is to the restore. */
export type TargetStanding =
  /** It has a twin in Proton: left be. */
  | "kept"
  /** It holds only with Nova: undone. */
  | "novaBlock"
  /**
   * It holds either way, in the same sheet, place and value as a declaration
   * that holds only with Nova in the reference build: undone.
   */
  | "movedOut"
  /**
   * It holds either way, beside a declaration that holds only with Nova in
   * the reference build, and Proton has the same property there with other
   * values only: undone.
   */
  | "changedBeside"
  /** Anything else of the target's own: left be, and stated again where undoing knocks it out. */
  | "base";

/** What a declaration of Proton's is to the restore. */
export type ProtonStanding =
  /** The target applies its twin. */
  | "protonKept"
  /** No twin, and in the reference build it holds only with Proton. */
  | "protonOnly161"
  /** No twin, although in the reference build it holds with either design: the target changed it. */
  | "baseDrift";

export type Standing = TargetStanding | ProtonStanding;

/** Whether Proton's declaration has no twin in the target, so that its elements need it stated again. */
export function isProtonLost(standing: Standing): boolean {
  return standing === "protonOnly161" || standing === "baseDrift";
}

export interface Alignment {
  /** Every declaration of Proton's, in the reference build's order, with its URLs as the target names them. */
  readonly proton: readonly Declared[];
  /** The target's declarations to undo: those standing as novaBlock, movedOut, or changedBeside. */
  readonly undo: readonly Declared[];
  /** The target's declarations standing as base. */
  readonly base: readonly Declared[];
  /** Every declaration the target applies, in its order. */
  readonly applied: readonly Declared[];
  /** The standing of every declaration in `proton` and `applied`. */
  readonly standing: ReadonlyMap<Declared, Standing>;
}

/**
 * Aligns the declarations of the reference build with those of the target,
 * each as `readDeclarations` reads them with that build's own properties.
 * `urlAliases` maps a URL of the reference build to the one by which the
 * target has the same file.
 */
export function alignBuilds(
  reference: readonly Declared[],
  target: readonly Declared[],
  urlAliases: ReadonlyMap<string, string>,
): Alignment {
  const proton = reference
    .filter((each) => each.sides.proton)
    .map((each) => ({ ...each, value: aliasUrls(each.value, urlAliases) }));
  const applied = target.filter((each) => each.sides.nova);
  const twinOf = pairTwins(proton, applied);

  // The reference build's Nova side tells a declaration that Nova moved out
  // of its blocks, or changed beside them, from one the target simply has.
  const nova = reference
    .filter((each) => each.sides.depends && each.sides.nova)
    .map((each) => ({ ...each, value: aliasUrls(each.value, urlAliases) }));
  const novaOnlyAt = new Set(
    nova.filter((each) => !each.sides.proton).map((each) => placeOf(each, true, each.value)),
  );
  const splitRules = new Set(nova.map(ruleOf));
  const protonValuesAt = Map.groupBy(proton, propertyOf);

  const standing = new Map<Declared, Standing>();
  const undo: Declared[] = [];
  const base: Declared[] = [];
  for (const each of applied) {
    const found = standingOf(each);
    standing.set(each, found);
    if (found === "base") base.push(each);
    else if (found !== "kept") undo.push(each);
  }
  for (const each of proton) {
    const lost = each.sides.depends ? "protonOnly161" : "baseDrift";
    standing.set(each, twinOf.has(each) ? "protonKept" : lost);
  }
  return { proton, undo, base, applied, standing };

  function standingOf(each: Declared): TargetStanding {
    if (twinOf.has(each)) return "kept";
    if (each.sides.depends) return "novaBlock";
    if (novaOnlyAt.has(placeOf(each, true, each.value))) return "movedOut";
    const protonValues = protonValuesAt.get(propertyOf(each)) ?? [];
    const otherValuesOnly =
      protonValues.length > 0 &&
      protonValues.every((twin) => twin.value.trim() !== each.value.trim());
    if (splitRules.has(ruleOf(each)) && otherValuesOnly) return "changedBeside";
    return "base";
  }
}

/**
 * Pairs each declaration the target applies with a twin of Proton's, one to
 * one, and returns the pairs both ways. A twin in the same sheet is taken
 * first, so that a declaration that both builds have where they had it pairs
 * with itself. And a declaration that holds whatever the pref says takes its
 * twin before one that holds only with Nova, so that a rule Nova repeats in
 * its block does not take the twin of the rule it repeats.
 */
function pairTwins(proton: readonly Declared[], applied: readonly Declared[]) {
  const byPreference = [
    ...applied.filter((each) => !each.sides.depends),
    ...applied.filter((each) => each.sides.depends),
  ];
  const twinOf = new Map<Declared, Declared>();
  const pair = (key: (each: Declared, novaEnabled: boolean) => string) => {
    const waiting = Map.groupBy(
      proton.filter((each) => !twinOf.has(each)),
      (each) => key(each, false),
    );
    for (const each of byPreference) {
      if (twinOf.has(each)) continue;
      const twin = waiting.get(key(each, true))?.shift();
      if (!twin) continue;
      twinOf.set(each, twin);
      twinOf.set(twin, each);
    }
  };
  pair((each, novaEnabled) => JSON.stringify([each.occurrence.url, identityOf(each, novaEnabled)]));
  pair(identityOf);
  return twinOf;
}

/**
 * The tree a declaration stands in: the document, or the shadow trees of the
 * kinds of element that load its sheet, in any order, since each build lists
 * them as it met them.
 */
const treeOf = ({ occurrence: { tree } }: Declared) =>
  tree === "document" ? tree : [...tree.hosts].sort();

/** What makes two declarations the same, the sheet they are in left out. */
function identityOf(each: Declared, novaEnabled: boolean): string {
  return JSON.stringify([
    treeOf(each),
    each.layer ?? null,
    each.selector,
    each.prop,
    each.value.trim(),
    each.important,
    each.unmodelled ?? null,
    reduceWrappers(each.wrappers, novaEnabled) ?? null,
  ]);
}

/** Where in a sheet a declaration stands, with its value. */
function placeOf(each: Declared, novaEnabled: boolean, value: string): string {
  return JSON.stringify([
    each.occurrence.url,
    treeOf(each),
    each.layer ?? null,
    each.selector,
    each.prop,
    each.important,
    reduceWrappers(each.wrappers, novaEnabled) ?? null,
    value.trim(),
  ]);
}

/** The rule a declaration stands in, by its sheet and selector. */
const ruleOf = (each: Declared) => JSON.stringify([each.occurrence.url, each.selector]);

/** The property a declaration sets in its rule, whatever the conditions. */
const propertyOf = (each: Declared) =>
  JSON.stringify([each.occurrence.url, each.selector, each.prop]);

/** A `url()` in CSS, with its quote and the URL as written. */
export const URL_IN_VALUE = /url\(\s*(["']?)([^"')\s]+)\1\s*\)/g;

/** The value with every URL that the aliases name replaced by the target's. */
export function aliasUrls(value: string, urlAliases: ReadonlyMap<string, string>): string {
  if (urlAliases.size === 0) return value;
  return value.replace(URL_IN_VALUE, (whole, quote: string, url: string) => {
    const alias = urlAliases.get(url);
    return alias === undefined ? whole : `url(${quote}${alias}${quote})`;
  });
}
