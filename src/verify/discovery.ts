// What a target's own stylesheets hold that the restore, derived from the
// reference build, was not made for. A report only: discovery never fails a
// build (docs/decisions/later-targets.md). The target's sheets are read for
// this and for nothing the restore is derived from.

import postcss from "postcss";
import { type Declared, readDeclarations } from "../generate/declarations.ts";
import type { LoadedSheets, SheetOccurrence } from "../generate/sheets.ts";

/** One build's stylesheets as laid out for reading, and the kinds of element its window held. */
export interface SheetsRead extends Pick<LoadedSheets, "elementKinds" | "unprobedHosts"> {
  readonly occurrences: readonly SheetOccurrence[];
}

/** A declaration of the target's, with what the reference build declares in its place. */
export interface Found {
  readonly sheet: string;
  readonly selector: string;
  readonly property: string;
  readonly value: string;
  /** The conditions around it, outermost first, as in `@media (prefers-contrast)`. */
  readonly conditions: readonly string[];
  /** The values that the reference build declares there with Nova only, and with Proton. */
  readonly reference: { readonly nova: readonly string[]; readonly proton: readonly string[] };
  /**
   * Whether the restore may reach it all the same: the reference build has a
   * declaration of the property that depends on the pref, on one of the
   * selectors of its rule, in any sheet, which the restore undoes or states
   * again. A guess from the reference build, not read from the written
   * restore, and it can be wrong both ways: the generator leaves some such
   * declarations out, and a selector written otherwise in the target is not
   * matched although it names the same elements.
   */
  readonly restoreReaches: boolean;
}

export interface Discovery {
  /**
   * Declarations that hold only with Nova in the target and that the
   * reference build does not have with Nova as written: new ones, and ones
   * whose value changed, matched by sheet, selector, and property.
   */
  readonly novaRules: readonly Found[];
  /**
   * Declarations that hold whatever the pref says in the target, on a
   * selector and property that the reference build declares, with none of
   * its Proton values, in a rule where the reference build has something
   * under the pref: a declaration of Nova's moved out of its pref block, or
   * one changed beside Nova's.
   */
  readonly outOfPrefBlock: readonly Found[];
  /**
   * Kinds of element that the reference build's window held and the
   * target's lacks, with the reference build's selectors that name them
   * among those the restore may write, as in a kind that the target renamed.
   */
  readonly kindsGone: readonly { readonly kind: string; readonly selectors: readonly string[] }[];
}

/**
 * Compares the target's stylesheets with the reference build's, from which
 * the restore is derived. Whether the restore reaches a declaration, and
 * which selectors are the restore's, is guessed from the reference build
 * (`Found.restoreReaches`, `Discovery.kindsGone`), not read from the written
 * restore.
 */
export function discover(reference: SheetsRead, target: SheetsRead): Discovery {
  const read = (build: SheetsRead) => readDeclarations(build.occurrences, () => true).declared;
  const ofReference = read(reference);
  const ofTarget = read(target);

  const at = (each: Declared) => JSON.stringify([each.selector, each.prop]);
  const inSheet = (each: Declared) =>
    JSON.stringify([each.occurrence.url, each.selector, each.prop]);
  const group = (key: (each: Declared) => string) => {
    const map = new Map<string, Declared[]>();
    for (const each of ofReference) map.set(key(each), [...(map.get(key(each)) ?? []), each]);
    return (each: Declared) => map.get(key(each)) ?? [];
  };
  const referenceInSheet = group(inSheet);
  const referenceAt = group(at);
  const selectorsUnderPref = new Set(
    ofReference.filter((each) => each.sides.depends && each.sides.nova).map((e) => e.selector),
  );
  const reached = new Set<string>();
  for (const each of ofReference) {
    if (!each.sides.depends) continue;
    for (const one of selectorsIn(each.selector)) reached.add(JSON.stringify([one, each.prop]));
  }
  const reaches = (each: Declared) =>
    selectorsIn(each.selector).some((one) => reached.has(JSON.stringify([one, each.prop])));

  const found = (each: Declared, there: readonly Declared[]): Found => ({
    sheet: each.occurrence.url,
    selector: each.selector,
    property: each.prop,
    value: each.value,
    conditions: each.wrappers.map(({ name, params }) => `@${name} ${params}`.trim()),
    reference: {
      nova: valuesOf(there.filter((other) => other.sides.depends && !other.sides.proton)),
      proton: valuesOf(there.filter((other) => other.sides.proton)),
    },
    restoreReaches: reaches(each),
  });

  const novaRules = ofTarget.flatMap((each) => {
    if (!each.sides.depends || !each.sides.nova) return [];
    const there = referenceInSheet(each);
    const asWritten = there.some(
      (other) => other.sides.depends && other.sides.nova && other.value === each.value,
    );
    return asWritten ? [] : [found(each, there)];
  });

  const outOfPrefBlock = ofTarget.flatMap((each) => {
    if (each.sides.depends || !selectorsUnderPref.has(each.selector)) return [];
    const there = referenceAt(each);
    if (there.length === 0) return [];
    const ofProton = there.filter((other) => other.sides.proton).map((other) => other.value);
    return ofProton.includes(each.value) ? [] : [found(each, there)];
  });

  // The reference build's selectors that the restore may write: of every
  // declaration that depends on the pref, and of every one of Proton's of a
  // property or token that some such declaration names. And which kinds of
  // element they name.
  const dependent = new Set(ofReference.filter((e) => e.sides.depends).map((e) => e.prop));
  const restoreSelectors = new Set(
    ofReference
      .filter((each) => each.sides.depends || (each.sides.proton && dependent.has(each.prop)))
      .map((each) => each.selector),
  );
  const known = new Set(reference.elementKinds);
  const present = new Set([...target.elementKinds, ...target.unprobedHosts]);
  const naming = new Map<string, Set<string>>();
  for (const selector of restoreSelectors) {
    for (const kind of kindsNamedIn(selector)) {
      if (!known.has(kind) || present.has(kind)) continue;
      naming.set(kind, (naming.get(kind) ?? new Set()).add(selector));
    }
  }
  const kindsGone = [...naming]
    .map(([kind, selectors]) => ({ kind, selectors: [...selectors].sort() }))
    .sort((a, b) => a.kind.localeCompare(b.kind));

  return { novaRules: unique(novaRules), outOfPrefBlock: unique(outOfPrefBlock), kindsGone };
}

const valuesOf = (declarations: readonly Declared[]) => [
  ...new Set(declarations.map((each) => each.value)),
];

/** The selectors of a rule, each with its white space made single spaces. */
const selectorsIn = (list: string) =>
  postcss.list.comma(list).map((one) => one.replace(/\s+/g, " ").trim());

/** Without repeats: a sheet that applies in several trees is read once for each. */
function unique(list: readonly Found[]): Found[] {
  const seen = new Set<string>();
  return list.filter((each) => {
    const text = JSON.stringify(each);
    if (seen.has(text)) return false;
    seen.add(text);
    return true;
  });
}

/**
 * The names in a selector that stand where a tag name can: at the start of a
 * compound, also inside `:is()` and the like. Some are not tag names, such as
 * the argument of `:-moz-locale-dir(rtl)`; the caller keeps those it knows as
 * kinds of element.
 */
function kindsNamedIn(selector: string): string[] {
  const bare = selector.replace(/"[^"]*"|'[^']*'|\[[^\]]*\]/g, "");
  return [...bare.matchAll(/(?:^|[\s>+~(,|])([a-zA-Z][\w-]*)/g)].map((match) => match[1] as string);
}
