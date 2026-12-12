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

import { subjectKey } from "./areas.ts";
import { type Declared, readDeclarations, reduceWrappers } from "./declarations.ts";
import type { Subject } from "./selectors.ts";
import { type SheetOccurrence, type SheetProbe, sheetOccurrences } from "./sheets.ts";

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
   * It holds either way, on a `::before` or `::after`, where a declaration
   * of the target's that is undone stands too: same sheet, layer, selector,
   * and conditions as they read with Nova. Nova's pseudo-element and Nova's
   * rule for it are one thing; undone, so that what Nova draws with it goes.
   */
  | "pseudoBeside"
  /**
   * It has no twin and holds either way, and it is about what Proton's
   * window has: an element the reference build's window holds or, for a
   * token, one that Proton declares too. 161 is the baseline (the owner's,
   * 2026-12-12): whatever the target has there that 161 has not goes, marked
   * as Nova's or not, as Firefox stops marking Nova's rules once the pref is
   * gone. Undone.
   */
  | "unmarked"
  /**
   * Anything else of the target's own, about what only the target has, such
   * as a new element or a new token: left be, and stated again where undoing
   * knocks it out.
   */
  | "base";

/**
 * Declarations of the target's own about what Proton's window has that carry
 * over what 161 does another way, and that undoing would take away: left be,
 * as `base`. By selector as read and, if given, property. Two ways so far:
 * 161 does it by script, with an inline style, which a user stylesheet's
 * `revert !important` would beat in 161 too; or 161 does it on an element
 * that the target removed, so that 161's rule, stated again, no longer
 * applies.
 */
export const CARRIED_OVER: readonly {
  readonly selector: string;
  readonly props?: readonly string[];
}[] = [
  // 161's `#updatePanelPadding` in SidebarState.sys.mjs sets the open box's
  // padding to `var(--space-small)`; 162.0's sidebar.css:37-39 does it instead.
  { selector: "#sidebar-container[hidden] ~ #sidebar-box", props: ["padding-inline-start"] },
  // 163 draws the account button's avatar with the button's own
  // `.toolbarbutton-icon` instead of `#fxa-avatar-image`, and moved 161's
  // rules for it there, with the same values (customizableui/panelUI-shared.css).
  { selector: "#fxa-toolbar-menu-button", props: ["list-style-image"] },
  ...["", ":-moz-locale-dir(rtl)", "::after"].map((end) => ({
    selector: `:root[fxastatus="not_configured"][fxa-avatar-icon-variant$="-circle"] #fxa-toolbar-menu-button:not([showing-callout]) .toolbarbutton-icon${end}`,
  })),
];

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
  /** The target's declarations to undo: those standing as novaBlock, movedOut, unmarked, or pseudoBeside. */
  readonly undo: readonly Declared[];
  /** The target's declarations standing as base. */
  readonly base: readonly Declared[];
  /**
   * Every declaration the target applies, in its order. One whose subjects
   * stand apart is split into copies, each with some of its subjects.
   */
  readonly applied: readonly Declared[];
  /** The standing of every declaration in `proton` and `applied`. */
  readonly standing: ReadonlyMap<Declared, Standing>;
  /**
   * Proton's declarations that name an image the target no longer has: not
   * in `proton`, so never stated again, since they would draw nothing. The
   * target's declarations of the same property for the same selector are
   * not undone, so that its elements keep the target's image.
   */
  readonly gone: readonly Declared[];
}

/** One build's stylesheets as the restore reads them. */
export interface BuildReading {
  readonly occurrences: readonly SheetOccurrence[];
  /** Every declaration of a token or of a property the build knows, in the order the sheets apply. */
  readonly declared: readonly Declared[];
}

/** Both builds as read, and lined up. */
export interface Builds {
  readonly reference: BuildReading;
  readonly target: BuildReading;
  readonly alignment: Alignment;
  /**
   * Firefox's cascade layers, in the target's order, then any that only the
   * reference build names.
   */
  readonly layers: readonly string[];
}

/**
 * Reads the stylesheets of both builds, each with its own properties, and
 * lines them up. `urlAliases`, `protonHas` and `goneUrls` as for `alignBuilds`.
 */
export function readBuilds(
  reference: SheetProbe,
  target: SheetProbe,
  urlAliases: ReadonlyMap<string, string>,
  protonHas: ReadonlySet<string>,
  goneUrls: ReadonlySet<string> = new Set(),
): Builds {
  const read = (probe: SheetProbe) => {
    const occurrences = sheetOccurrences(probe);
    const known = (prop: string) => prop.startsWith("--") || prop in probe.longhands;
    return { occurrences, ...readDeclarations(occurrences, known) };
  };
  const ofReference = read(reference);
  const ofTarget = read(target);
  return {
    reference: ofReference,
    target: ofTarget,
    alignment: alignBuilds(
      ofReference.declared,
      ofTarget.declared,
      urlAliases,
      protonHas,
      goneUrls,
    ),
    layers: [...new Set([...ofTarget.layers, ...ofReference.layers])],
  };
}

/**
 * Aligns the declarations of the reference build with those of the target,
 * each as `readDeclarations` reads them with that build's own properties.
 * `urlAliases` maps a URL of the reference build to the one by which the
 * target has the same file. `protonHas` holds, by `subjectKey`, the subjects
 * of the target's declarations that the reference build's window was found
 * to have (`findInProton`); none if left out. `goneUrls` holds the URLs of
 * the reference build's images that the target no longer has at all.
 */
export function alignBuilds(
  reference: readonly Declared[],
  target: readonly Declared[],
  urlAliases: ReadonlyMap<string, string>,
  protonHas: ReadonlySet<string> = new Set(),
  goneUrls: ReadonlySet<string> = new Set(),
): Alignment {
  const namesGone = (each: Declared) =>
    [...each.value.matchAll(URL_IN_VALUE)].some(({ 2: url = "" }) =>
      goneUrls.has(URL.parse(url, each.occurrence.url)?.href ?? url),
    );
  const ofProton = reference.filter((each) => each.sides.proton);
  const gone = ofProton.filter(namesGone);
  const proton = ofProton
    .filter((each) => !namesGone(each))
    .map((each) => ({ ...each, value: aliasUrls(each.value, urlAliases) }));
  // Where Proton's image is gone, the target's own for the same selector is kept.
  const replacesGone = new Set(gone.map((each) => `${each.selector}\n${each.prop}`));
  const sideNova = target.filter((each) => each.sides.nova);
  const twinOf = pairTwins(proton, sideNova);

  // The reference build's Nova side tells a declaration that Nova moved out
  // of its blocks from one the target simply has.
  const novaOnlyAt = new Set(
    reference
      .filter((each) => each.sides.depends && each.sides.nova && !each.sides.proton)
      .map((each) => placeOf(each, true, aliasUrls(each.value, urlAliases))),
  );

  // The tokens Proton declares, which a target's own declaration of one
  // changes: also one only declared with an image that is gone.
  const protonTokens = new Set(
    ofProton.filter((each) => each.prop.startsWith("--")).map((each) => each.prop),
  );

  const standing = new Map<Declared, Standing>();
  // Sorts a declaration, split by subject where its subjects stand apart: a
  // copy with the subjects `ours` holds of gets `yes`, the rest `no`.
  const sortSplit = (
    each: Declared,
    ours: (subject: Subject) => boolean,
    yes: TargetStanding,
    no: TargetStanding,
  ): Declared[] => {
    const mine = each.subjects.filter(ours);
    const theirs = each.subjects.filter((subject) => !ours(subject));
    if (theirs.length === 0 || mine.length === 0) {
      standing.set(each, mine.length > 0 || each.subjects.length === 0 ? yes : no);
      return [each];
    }
    const copies = [
      { ...each, subjects: mine },
      { ...each, subjects: theirs, inexpressible: [] },
    ];
    standing.set(copies[0] as Declared, yes);
    standing.set(copies[1] as Declared, no);
    return copies;
  };

  // A declaration of the target's own whose rule is about elements Proton has
  // and others it lacks is split: undone on the first, left be on the others.
  const sorted = sideNova.flatMap((each) => {
    const standingOfEach = standingOf(each);
    if (standingOfEach !== "unmarked") {
      standing.set(each, standingOfEach);
      return [each];
    }
    return sortSplit(each, ({ base }) => inProton(each, base), "unmarked", "base");
  });
  // A pseudo-element's own declarations stand beside what Nova does with it:
  // on each subject of the rule that a declaration undone there has.
  const undoneAt = new Map<string, Set<string>>();
  for (const each of sorted) {
    if (!isUndone(standing.get(each))) continue;
    const at = undoneAt.get(ruleOf(each)) ?? new Set<string>();
    undoneAt.set(ruleOf(each), at);
    for (const { base, tail } of each.subjects) at.add(base + tail);
  }
  const applied = sorted.flatMap((each) => {
    const at = undoneAt.get(ruleOf(each));
    if (standing.get(each) !== "base" || !onPseudoElement(each) || !at) return [each];
    if (each.subjects.length === 0) {
      standing.set(each, "pseudoBeside");
      return [each];
    }
    standing.delete(each);
    return sortSplit(each, ({ base, tail }) => at.has(base + tail), "pseudoBeside", "base");
  });
  const undo = applied.filter((each) => isUndone(standing.get(each)));
  const base = applied.filter((each) => standing.get(each) === "base");
  for (const each of proton) {
    const lost = each.sides.depends ? "protonOnly161" : "baseDrift";
    standing.set(each, twinOf.has(each) ? "protonKept" : lost);
  }
  return { proton, undo, base, applied, standing, gone };

  function standingOf(each: Declared): TargetStanding {
    if (twinOf.has(each)) return "kept";
    if (each.sides.depends) return "novaBlock";
    if (novaOnlyAt.has(placeOf(each, true, each.value))) return "movedOut";
    if (
      aboutProtons(each) &&
      !carriedOver(each) &&
      !replacesGone.has(`${each.selector}\n${each.prop}`)
    ) {
      return "unmarked";
    }
    return "base";
  }

  function aboutProtons(each: Declared): boolean {
    if (each.prop.startsWith("--") && !protonTokens.has(each.prop)) return false;
    return each.subjects.some(({ base }) => inProton(each, base));
  }

  function carriedOver(each: Declared): boolean {
    return CARRIED_OVER.some(
      ({ selector, props }) =>
        each.selector === selector && (props === undefined || props.includes(each.prop)),
    );
  }

  function inProton(each: Declared, base: string): boolean {
    return protonHas.has(subjectKey(each.occurrence.tree, base));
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

/** The rule a declaration of the target stands in, with its conditions as they read with Nova. */
function ruleOf(each: Declared): string {
  return JSON.stringify([
    each.occurrence.url,
    treeOf(each),
    each.layer ?? null,
    each.selector,
    reduceWrappers(each.wrappers, true) ?? null,
  ]);
}

const isUndone = (standing: Standing | undefined) =>
  standing === "novaBlock" ||
  standing === "movedOut" ||
  standing === "unmarked" ||
  standing === "pseudoBeside";

/** Whether every element the declaration is about is a `::before` or an `::after`. */
const onPseudoElement = ({ subjects }: Declared) =>
  subjects.length > 0 &&
  subjects.every(({ pseudo }) => pseudo === "::before" || pseudo === "::after");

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
