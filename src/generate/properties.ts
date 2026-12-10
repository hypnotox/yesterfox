// Derives the part of the restore that puts standard properties back to what
// Proton's rules in Firefox 161 give them, on a target build.
//
// A rule that holds only with Nova cannot be switched off from a user
// stylesheet, and what its elements had without it is whatever the rest of
// Firefox's rules say. So each declaration of the target's that is Nova's is
// undone with `revert`, which leaves the element what Firefox's built-in
// sheets give it, and above that every declaration Proton makes of the same
// property is stated again, for those elements only and in Proton's order.
// Elements for which Proton has a declaration that the target lacks get the
// same replay. Between the two, what the target itself declares either way on
// the elements it undoes is stated again too, as `revert` took it as well:
// the fill. Proton's replay is above it, so Proton wins wherever it declares
// the property on the element.
//
// `revert` also undoes rules that were never read, and an important
// declaration of a user stylesheet beats what scripts set on an element. So
// nothing else is touched: not what both builds declare alike, not kinds of
// element that were absent when the target's sheets were probed, and not
// elements for which one of the rules to state cannot be stated here.

import type { Builds, Standing } from "./align.ts";
import type { AreaScope } from "./areas.ts";
import {
  type Declared,
  type Described,
  describe,
  type Line,
  reduceWrappers,
  replayLayers,
  tokensIn,
  withoutHairline,
  writeRules,
} from "./declarations.ts";
import {
  isCompound,
  isOutOfReach,
  mayCoincide,
  type Reach,
  reachable,
  type Subject,
  subjectOf,
} from "./selectors.ts";
import { namespacesOf, type SheetOccurrence, type SheetProbe, type Tree } from "./sheets.ts";

export interface PropertyRestore {
  /** Namespace prefixes that the selectors use, with their URLs. */
  readonly namespaces: Readonly<Record<string, string>>;
  /** The cascade layers the rules use, from lowest priority to highest. */
  readonly layers: readonly string[];
  readonly css: string;
  readonly report: {
    /** Declarations in the stylesheet that undo one of the target's, counted once for each selector. */
    readonly cancelling: number;
    /** Declarations in the stylesheet that state one of Proton's again, counted likewise. */
    readonly replayed: number;
    /**
     * Declarations that the target makes either way and that are stated
     * again beneath Proton's, on elements whose declarations are undone.
     */
    readonly filled: readonly Described[];
    /** Declarations to undo or state again that could not be carried over. */
    readonly unsupported: readonly { url: string; selector: string; reason: string }[];
    /**
     * Declarations of Proton's, or of the fill, that a user stylesheet cannot
     * state. Their elements keep the target's rules for these properties.
     */
    readonly leftAlone: readonly Described[];
    /** Declarations in which a construct that user stylesheets lack was replaced. */
    readonly substituted: readonly Described[];
    /**
     * Declarations that take a token which may hold a reserved colour, and
     * are stated once more for each such colour, under a query for it.
     */
    readonly queried: readonly Described[];
    /**
     * Selectors for the elements that are kept out of a group of properties
     * so that those queries are right: elements that declare the token
     * themselves, and the root element where a queried rule could be about it.
     */
    readonly keptOutForQueries: readonly string[];
    /**
     * Declarations that would have been undone or stated again, but only for
     * kinds of element that the target's window did not hold; not written.
     */
    readonly outOfReach: readonly Described[];
  };
}

// A document's own rules apply to its elements and not inside shadow trees,
// while a user stylesheet applies in every tree. Only elements of the
// document have the root element as an ancestor.
const IN_DOCUMENT = ":root, :root *";

/** One declaration of a standard property, with where it stands. */
interface Stated extends Declared {
  /**
   * Elements that an inexpressible selector is about and that can be named
   * all the same: a shadow tree's host, and what is slotted into it.
   */
  readonly reached: readonly Pick<Subject, "base" | "pseudo">[];
  readonly standing: Standing;
}

const kindOf = (tree: Tree) => (tree === "document" ? "document" : "shadow");

/** What the property part needs to know of the builds besides their stylesheets. */
export type PropertyProbe = Pick<SheetProbe, "documentUrl" | "longhands" | "reservedColors"> &
  Reach & {
    /**
     * Properties whose longhands differ between the builds. The part refuses
     * to state any of them, since its groups could be wrong in one build.
     */
    readonly longhandsDiffering: readonly string[];
  };

/**
 * What holds the property part to one area of the window, for the restore
 * in parts (docs/decisions/selectable-parts.md). Without any of it the part
 * is the whole window's.
 */
export interface PropertyScope {
  /**
   * The area to hold the rules to. The document's rules then reach only the
   * area's elements of the document (`inArea`). A shadow tree's rules, which
   * reach elements of the document too, such as their host, are written for
   * the area's elements of the document, and once more for elements of
   * shadow trees under a container query on the area (`gate`) where
   * `gateSubject` says so.
   */
  readonly area?: AreaScope;
  /**
   * Whether the part keeps the rules about a subject, of the sheet at `url`
   * in `tree`; the others are left out, as if their selector named nothing.
   */
  readonly keepSubject?: (tree: Tree, base: string, url: string) => boolean;
  /** Whether the rules of a shadow tree about a subject get their copy for the area's elements inside shadow trees. */
  readonly gateSubject?: (tree: Tree, base: string) => boolean;
}

/**
 * Derives the property part for the target from both builds as aligned.
 * `probed` holds the target's reach, and the longhands and reserved colours
 * of both builds together; `scope` holds the part to one area.
 */
export function derivePropertyRestore(
  builds: Builds,
  probed: PropertyProbe,
  scope: PropertyScope = {},
): PropertyRestore {
  const { documentUrl, longhands, reservedColors } = probed;
  const { area, keepSubject, gateSubject } = scope;
  const { alignment } = builds;
  const occurrences = [...builds.reference.occurrences, ...builds.target.occurrences];
  const stated = (each: Declared): Stated => ({
    ...each,
    reached: each.inexpressible.flatMap(({ part }) => reachedBy(part, each.occurrence.tree)),
    standing: alignment.standing.get(each) ?? "base",
  });
  const isProperty = (each: Declared) => !each.prop.startsWith("--") && each.prop in longhands;
  const proton = alignment.proton.filter(isProperty).map(stated);
  const undo = alignment.undo.filter(isProperty).map(stated);
  const base = alignment.base.filter(isProperty).map(stated);
  // Every declaration of a token in either build, which a property's value may take.
  const tokenDeclarations: TokenDeclaration[] = [
    ...builds.reference.declared,
    ...builds.target.declared,
  ]
    .filter((each) => each.prop.startsWith("--"))
    .map((each) => ({
      token: each.prop,
      value: each.value.trim(),
      subjects: each.subjects,
      nameable: each.inexpressible.length === 0,
    }));

  // What is undone, and what Proton declares that the target lacks, say which
  // elements need which properties put back.
  const lost = proton.filter(
    (each) => each.standing === "protonOnly161" || each.standing === "baseDrift",
  );
  const unsupported = new Map<string, { url: string; selector: string; reason: string }>();
  for (const each of [...undo, ...lost]) {
    for (const { part, reason } of each.inexpressible) {
      const url = each.occurrence.url;
      unsupported.set(`${url}\n${part}`, { url, selector: part, reason });
    }
  }

  // Properties compete for the same thing if a shorthand in use sets both, or
  // if they are the physical and the logical name of one thing.
  const leader = new Map<string, string>();
  const find = (name: string): string => {
    const up = leader.get(name);
    if (up === undefined || up === name) return name;
    const top = find(up);
    leader.set(name, top);
    return top;
  };
  const join = (a: string, b: string) => leader.set(find(a), find(b));
  const longhandsOf = (prop: string) => longhands[prop] as readonly string[];
  for (const { prop } of [...proton, ...undo, ...base]) {
    const set = longhandsOf(prop);
    if (set.length > 100) throw new Error(`The property ${prop} is not modelled.`);
    for (const longhand of set) {
      join(longhand, set[0] as string);
      join(longhand, `any:${directionless(longhand)}`);
    }
  }
  const groupOf = (prop: string) => find(longhandsOf(prop)[0] as string);

  // Rules for kinds of element that the target's window did not hold would
  // match nothing there; they are left out and listed. The subjects that the
  // scope does not keep are left out too, without a word.
  const outOfReach = new Map<Stated, Described>();
  const reachableOf = (each: Stated) =>
    each.subjects.filter((subject) => !isOutOfReach(subject, probed));
  const kept = (each: Stated, subjects: readonly Subject[]) =>
    keepSubject
      ? subjects.filter((subject) =>
          keepSubject(each.occurrence.tree, subject.base, each.occurrence.url),
        )
      : subjects;
  const inReach = (each: Stated) => {
    const reached = reachableOf(each);
    if (reached.length === 0 && each.subjects.length > 0) outOfReach.set(each, describe(each));
    return kept(each, reached);
  };

  const touched = new Map<string, Map<string, { subject: Subject; tree: Tree }>>();
  /** The elements whose declarations of a group are undone, which the fill is for. */
  const undone = new Map<string, Subject[]>();
  for (const each of [...undo, ...lost]) {
    if (each.unmodelled) {
      throw new Error(
        `A property to undo or state again stands inside ${each.unmodelled}, which is not modelled (${each.occurrence.url}).`,
      );
    }
    const group = groupOf(each.prop);
    const known = touched.get(group) ?? new Map();
    touched.set(group, known);
    for (const subject of inReach(each)) {
      known.set(`${kindOf(each.occurrence.tree)}\n${subject.base}\n${subject.pseudo}`, {
        subject,
        tree: each.occurrence.tree,
      });
    }
    // Whether a declaration of the target's is a fill does not depend on the
    // scope: a subject kept may share it with an undone one that is not.
    if (each.standing !== "protonOnly161" && each.standing !== "baseDrift") {
      undone.set(group, [...(undone.get(group) ?? []), ...reachableOf(each)]);
    }
  }
  // The target's own declarations that `revert` takes from an element it undoes.
  const fills = base.filter((each) => {
    const against = undone.get(groupOf(each.prop)) ?? [];
    return each.subjects.some((subject) => against.some((other) => mayCoincide(subject, other)));
  });

  const CANCEL = "yesterfox-properties-cancel";
  const fillLayers = replayLayers("yesterfox-fill-properties", builds.layers);
  const layers = replayLayers("yesterfox-properties", builds.layers);

  const { kinds, apart } = reachable(probed);
  // The area's elements of the document. An area's roots need not start at
  // the root element, so the document is required as well: a root of the
  // area inside a shadow tree is not the area's.
  const inAreaOfDocument = area ? `:where(${IN_DOCUMENT}):where(${area.inArea})` : "";
  const inDocument = `${inAreaOfDocument || `:where(${IN_DOCUMENT})`}${kinds}${apart}`;
  // A document's rule stated among the elements of shadow trees' rules keeps
  // to the document's elements; with an area, `nest` holds it to the area.
  const inTree = (tree: Tree) =>
    tree === "document" ? `:where(${IN_DOCUMENT})${kinds}${apart}` : "";

  // What a user stylesheet cannot say as Firefox's own sheets do:
  // - `env()` gives nothing there for the names Firefox keeps to itself.
  //   `env(hairline)` is one device pixel, taken here as one CSS pixel, which
  //   is too thick on denser displays.
  // - A reserved colour keyword is invalid in a declaration that also uses
  //   `var()`, whether it is written there or arrives through a token.
  // A declaration of Proton's or of the fill that cannot be stated would be
  // missing from what is stated again, so its elements are kept out of the
  // undoing and the replay of its properties altogether and stay as the
  // target has them.
  const reserved =
    reservedColors.length > 0
      ? new RegExp(`(?<![\\w-])(${reservedColors.join("|")})(?![\\w-])`)
      : undefined;
  const mayBeReserved = tokensThatMayHold(occurrences, reserved);
  // A token with a declaration that was not read with its rule, such as one
  // inside `@keyframes`, has a value that nothing here accounts for.
  const unread = new Map<string, number>();
  for (const occurrence of occurrences) {
    occurrence.root.walkDecls(/^--/, ({ prop }) => {
      unread.set(prop, (unread.get(prop) ?? 0) + 1);
    });
  }
  for (const { token } of tokenDeclarations) unread.set(token, (unread.get(token) ?? 0) - 1);
  const holdings = reserved
    ? holdingsOf(
        tokenDeclarations.filter(({ token }) => mayBeReserved.has(token)),
        reserved,
        new Set([...unread].filter(([, count]) => count !== 0).map(([token]) => token)),
        mayBeReserved,
      )
    : new Map<string, Holding>();
  /**
   * How to state a declaration; undefined if a user stylesheet cannot.
   *
   * A value that takes one token which may hold a reserved colour is stated
   * as it is, which is valid whenever the token holds something else, and
   * once more for each colour the token may hold, with the keyword written
   * out, under a style query for the token having exactly that value. The
   * query's rule comes later and so wins when it applies. This takes that
   * the token's value on the element is its value on the element's parent,
   * which a style query asks about: so it is only done where every value of
   * the token is such a keyword or free of one, and what declares the token
   * itself is kept out where the rule could be about it, as is the root
   * element (`declaring`, and where `keptOut` is filled).
   */
  const statementsFor = (each: Stated): Statement | undefined => {
    const value = withoutHairline(each.value);
    if (value.includes("env(")) return undefined;
    if (!value.includes("var(")) return { value, variants: [], declaring: [] };
    if (reserved?.test(value)) return undefined;
    const risky = [...new Set(tokensIn(value).filter((token) => mayBeReserved.has(token)))];
    if (risky.length === 0) return { value, variants: [], declaring: [] };
    const [token] = risky;
    const holding = token === undefined ? undefined : holdings.get(token);
    if (risky.length > 1 || token === undefined || !holding) return undefined;
    // Beside another `var()` the keyword could not be written out either.
    const reference = new RegExp(`var\\(\\s*${token}\\s*\\)`, "g");
    if (value.replace(reference, "").includes("var(")) return undefined;
    return {
      value,
      variants: holding.keywords.map((keyword) => ({
        query: `style(${token}: ${keyword})`,
        value: value.replace(reference, keyword),
      })),
      declaring: holding.declaring,
    };
  };
  // The same goes for a rule whose selector cannot be expressed but whose
  // elements can be named: a shadow tree's rule for what is slotted into it.
  const leftAlone = new Map<string, Stated[]>();
  const keptOut = new Map<string, Pick<Subject, "base" | "pseudo">[]>();
  const keptOutForQueries = new Set<string>();
  for (const each of [...proton, ...fills]) {
    const group = groupOf(each.prop);
    if (!touched.has(group)) continue;
    const statement = statementsFor(each);
    const unstatable = statement === undefined && each.subjects.length > 0;
    // Proton's own, which only the replay can give, must be stated.
    if (unstatable && each.standing === "protonOnly161") {
      throw new Error(
        `A declaration that holds only with Proton cannot be stated in a user stylesheet: ${each.prop}: ${each.value} (${each.occurrence.url}).`,
      );
    }
    const out = [...(unstatable ? each.subjects : []), ...each.reached];
    if (out.length > 0) leftAlone.set(group, [...(leftAlone.get(group) ?? []), each]);
    // Where a query stands in for the token's value, whatever the rule may be
    // about whose own value of the token need not be its parent's is kept
    // out as well: what declares the token itself, and the root element,
    // which has no parent. A selector with a combinator is about an element
    // that has one, and a pseudo-element asks the element it belongs to.
    if (statement && statement.variants.length > 0) {
      const forQuery: Pick<Subject, "base" | "pseudo">[] = [];
      for (const subject of each.subjects) {
        for (const declaring of statement.declaring) {
          if (mayCoincide(subject, declaring)) forQuery.push(declaring);
        }
        if (subject.pseudo === "" && isCompound(subject.base)) {
          forQuery.push({ base: `${subject.base}:root`, pseudo: "" });
        }
      }
      for (const { base, pseudo } of forQuery) keptOutForQueries.add(base + pseudo);
      out.push(...forQuery);
    }
    if (out.length > 0) keptOut.set(group, [...(keptOut.get(group) ?? []), ...out]);
  }
  /** What keeps those elements out of a selector. */
  const except = (group: string, pseudo: string): string => {
    const bases = (keptOut.get(group) ?? [])
      .filter((subject) => subject.pseudo === pseudo)
      .map((subject) => subject.base);
    // Inside `:where()` so that it adds nothing to the specificity of the rules within.
    return bases.length > 0 ? `:where(:not(${[...new Set(bases)].join(", ")}))` : "";
  };

  // Rules are written inside a rule that says which elements they are for at
  // all, once for each layer and group of properties, and for an area, once
  // more under its container query. Rules for different groups never
  // compete, so only the order within a group has to be kept.
  type Nested = { parent: string; gate: string | undefined; lines: Line[] };
  const nested = new Map<string, Map<string, Nested>>();
  const nestOnce = (
    layer: string,
    group: string,
    parent: string,
    gate: string | undefined,
    line: Line,
  ) => {
    const rules = nested.get(layer) ?? new Map<string, Nested>();
    nested.set(layer, rules);
    const key = `${group}\n${gate ?? ""}\n${parent}`;
    const rule = rules.get(key) ?? { parent, gate, lines: [] };
    rules.set(key, rule);
    rule.lines.push(line);
  };
  /**
   * Nests `line` in `parent`. A parent that `beyond` says reaches past the
   * document's elements, among those of shadow trees' rules, is held to the
   * area's elements of the document, and if `beyond` is a shadow tree's rule
   * whose subject `gateSubject` lets through, written once more for elements
   * of shadow trees, under the area's container query.
   */
  const nest = (
    layer: string,
    group: string,
    parent: string,
    line: Line,
    beyond?: { readonly tree: Tree; readonly base: string },
  ) => {
    if (!area || !beyond) {
      nestOnce(layer, group, parent, undefined, line);
      return;
    }
    if (beyond.tree !== "document" && (gateSubject?.(beyond.tree, beyond.base) ?? true)) {
      nestOnce(layer, group, `${parent}:where(:not(${IN_DOCUMENT}))`, area.gate, line);
    }
    nestOnce(layer, group, `${parent}${inAreaOfDocument}`, undefined, line);
  };

  const differing = new Set(probed.longhandsDiffering);
  const refuseDiffering = (each: Stated) => {
    if (differing.has(each.prop)) {
      throw new Error(
        `The longhands of ${each.prop} differ between the builds, so it cannot be stated for both (${each.occurrence.url}).`,
      );
    }
  };

  // What the target applies of Nova's is undone wherever it applies it. If
  // Proton applies it too, under conditions of its own, the replay says so.
  let cancelling = 0;
  for (const each of undo) {
    const wrappers = reduceWrappers(each.wrappers, true);
    if (!wrappers) continue;
    const group = groupOf(each.prop);
    for (const subject of inReach(each)) {
      refuseDiffering(each);
      cancelling++;
      const { tree } = each.occurrence;
      const parent = `${tree === "document" ? inDocument : `:where(*)${apart}`}${except(group, subject.pseudo)}`;
      nest(
        CANCEL,
        group,
        parent,
        {
          wrappers,
          selector: `${subject.base}&${subject.tail}`,
          declaration: `${each.prop}: revert !important`,
        },
        tree === "document" ? undefined : { tree, base: subject.base },
      );
    }
  }

  // Proton's declarations, and beneath them the fill, are stated again for
  // the elements concerned only.
  let replayed = 0;
  const filled: Stated[] = [];
  const substituted: Stated[] = [];
  const queried: Stated[] = [];
  const replay = (each: Stated, fill: boolean) => {
    const wrappers = reduceWrappers(each.wrappers, fill);
    const group = groupOf(each.prop);
    const known = touched.get(group);
    const statement = statementsFor(each);
    if (!wrappers || !known || statement === undefined) return;
    const { value, variants } = statement;
    const layer = (fill ? fillLayers : layers).nameOf(
      each.occurrence.tree,
      each.layer,
      each.important,
    );
    let written = 0;
    const reached = reachableOf(each);
    const subjects = kept(each, reached);
    const wouldMatter = each.subjects.some((subject) =>
      [...known.values()].some((other) => mayCoincide(subject, other.subject)),
    );
    if (reached.length === 0 && wouldMatter) outOfReach.set(each, describe(each));
    for (const subject of subjects) {
      const coinciding = [...known.values()].filter((other) => mayCoincide(subject, other.subject));
      for (const kind of new Set(coinciding.map((other) => kindOf(other.tree)))) {
        // The elements concerned: those of the group with this pseudo-element, in this kind of tree.
        const among = [...known.values()]
          .filter((other) => kindOf(other.tree) === kind && other.subject.pseudo === subject.pseudo)
          .map((other) => other.subject.base);
        const parent = `:where(${among.join(",\n")})${kind === "document" ? inDocument : apart}${except(group, subject.pseudo)}`;
        const own = kind === "document" ? "" : inTree(each.occurrence.tree);
        const selector = `${subject.base}&${own}${subject.tail}`;
        const beyond =
          kind === "document" ? undefined : { tree: each.occurrence.tree, base: subject.base };
        nest(
          layer,
          group,
          parent,
          { wrappers, selector, declaration: `${each.prop}: ${value} !important` },
          beyond,
        );
        for (const variant of variants) {
          nest(
            layer,
            group,
            parent,
            {
              wrappers: [...wrappers, { name: "container", params: variant.query }],
              selector,
              declaration: `${each.prop}: ${variant.value} !important`,
            },
            beyond,
          );
        }
        written++;
      }
    }
    if (written === 0) return;
    if (each.unmodelled) {
      throw new Error(
        `A rule inside ${each.unmodelled} would have to be stated again, which is not modelled (${each.occurrence.url}).`,
      );
    }
    refuseDiffering(each);
    if (fill) filled.push(each);
    else replayed += written;
    if (value !== each.value) substituted.push(each);
    if (variants.length > 0) queried.push(each);
  };
  for (const [all, fill] of [
    [fills, true],
    [proton, false],
  ] as const) {
    for (const each of all) if (each.occurrence.tree !== "document") replay(each, fill);
    for (const each of all) if (each.occurrence.tree === "document") replay(each, fill);
  }

  const order = [CANCEL, ...fillLayers.order, ...layers.order].filter((layer) => nested.has(layer));

  let css = "";
  for (const layer of order) {
    for (const { parent, gate, lines } of nested.get(layer)?.values() ?? []) {
      const rule = `${parent} {\n${writeRules(lines)}}\n`;
      css += `@layer ${layer} {\n${gate === undefined ? rule : `@container ${gate} {\n${rule}}\n`}}\n`;
    }
  }
  return {
    namespaces: namespacesOf(occurrences),
    layers: order,
    css: `@-moz-document url("${documentUrl}") {\n${css}}\n`,
    report: {
      cancelling,
      replayed,
      filled: filled.map(describe),
      unsupported: [...unsupported.values()],
      leftAlone: [...leftAlone.values()].flat().map(describe),
      substituted: substituted.map(describe),
      queried: queried.map(describe),
      keptOutForQueries: [...keptOutForQueries].sort(),
      outOfReach: [...outOfReach.values()],
    },
  };
}

/** One declaration of a token, with the elements it is made on. */
interface TokenDeclaration {
  readonly token: string;
  readonly value: string;
  /** The selectors of its rule that a user stylesheet can express. */
  readonly subjects: readonly Subject[];
  /** Whether a user stylesheet can express every selector of its rule. */
  readonly nameable: boolean;
}

/** How a declaration is stated: as it is, and once more for each query. */
interface Statement {
  readonly value: string;
  readonly variants: readonly { readonly query: string; readonly value: string }[];
  /** What declares the token itself, other than the root element. */
  readonly declaring: readonly Subject[];
}

/** What is known of a token that may hold a reserved colour. */
interface Holding {
  /** The reserved colours it may hold, each as its whole value. */
  readonly keywords: readonly string[];
  /** The elements and pseudo-elements, other than the root element, that it is declared on. */
  readonly declaring: readonly Subject[];
}

/**
 * For each token that may hold a reserved colour and whose every declaration
 * is plain, what it may hold. A declaration is plain if its value is such a
 * keyword and nothing else, or takes nothing from a token that may hold one,
 * or is one `var()` of a token that is plain itself, whose keywords it may
 * then hold too. A token with any other declaration, such as a keyword
 * inside `color-mix()`, or with a declaration on elements that cannot be
 * named, or with one of the `unread` declarations, is left out.
 */
function holdingsOf(
  declarations: readonly TokenDeclaration[],
  reserved: RegExp,
  unread: ReadonlySet<string>,
  mayBeReserved: ReadonlySet<string>,
): Map<string, Holding> {
  const whole = new RegExp(`^(?:${reserved.source})$`);
  const byToken = new Map<string, TokenDeclaration[]>();
  for (const declaration of declarations) {
    byToken.set(declaration.token, [...(byToken.get(declaration.token) ?? []), declaration]);
  }
  const holdings = new Map<string, Holding>();
  const visiting = new Set<string>();
  const holdingOf = (token: string): Holding | undefined => {
    if (holdings.has(token)) return holdings.get(token);
    if (visiting.has(token)) return undefined;
    visiting.add(token);
    const keywords = new Set<string>();
    const declaring = new Map<string, Subject>();
    let plain = !unread.has(token);
    for (const { value, subjects, nameable } of byToken.get(token) ?? []) {
      if (!nameable) plain = false;
      for (const subject of subjects) {
        // The root element's value is what everything else inherits; a
        // pseudo-element of it is like any other element that declares.
        if (subject.root && subject.pseudo === "") continue;
        declaring.set(`${subject.base}\n${subject.pseudo}`, subject);
      }
      const source = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
      if (whole.test(value)) keywords.add(value);
      else if (reserved.test(value)) plain = false;
      else if (source !== undefined && mayBeReserved.has(source)) {
        const from = holdingOf(source);
        if (from) for (const keyword of from.keywords) keywords.add(keyword);
        else plain = false;
      } else if (tokensIn(value).some((other) => mayBeReserved.has(other))) plain = false;
    }
    visiting.delete(token);
    if (!plain) return undefined;
    const holding = { keywords: [...keywords].sort(), declaring: [...declaring.values()] };
    holdings.set(token, holding);
    return holding;
  };
  for (const token of byToken.keys()) holdingOf(token);
  return holdings;
}

/**
 * The tokens that some declaration sets to one of the reserved colours, or
 * to something that takes its value from such a token.
 */
function tokensThatMayHold(
  occurrences: readonly SheetOccurrence[],
  reserved: RegExp | undefined,
): Set<string> {
  const holding = new Set<string>();
  if (!reserved) return holding;
  const refersTo = new Map<string, Set<string>>();
  for (const occurrence of occurrences) {
    occurrence.root.walkDecls((declaration) => {
      if (!declaration.prop.startsWith("--")) return;
      if (reserved.test(declaration.value)) holding.add(declaration.prop);
      const references = refersTo.get(declaration.prop) ?? new Set();
      refersTo.set(declaration.prop, references);
      for (const token of tokensIn(declaration.value)) references.add(token);
    });
  }
  for (let grown = true; grown; ) {
    grown = false;
    for (const [token, references] of refersTo) {
      if (!holding.has(token) && [...references].some((other) => holding.has(other))) {
        holding.add(token);
        grown = true;
      }
    }
  }
  return holding;
}

/**
 * The elements that a selector of a shadow tree's sheet is about, if it is
 * one that a user stylesheet cannot express and they can be named from the
 * outside all the same: the host, for a selector that depends on what is
 * around the host, and the host's children, for `::slotted()`.
 */
function reachedBy(part: string, tree: Tree): Pick<Subject, "base" | "pseudo">[] {
  if (tree === "document") return [];
  const hosts = `:is(${tree.hosts.join(", ")})`;
  const slotted = /::slotted\(/.exec(part);
  if (slotted) {
    const pseudo = /\)(::[\w-]+)[^)]*$/.exec(part)?.[1] ?? "";
    return [{ base: `${hosts} > *`, pseudo }];
  }
  const subject = subjectOf(part);
  const aboutHost = part.startsWith(":host") && isCompound(subject.base);
  return aboutHost ? [{ base: hosts, pseudo: subject.pseudo }] : [];
}

/**
 * A property's name with the side, corner, or axis it is about taken out, so
 * that the physical and the logical name of one thing come out the same.
 */
function directionless(name: string): string {
  return name
    .replace(/^(top|right|bottom|left)$/, "inset")
    .replace(/^inset-(block|inline)-(start|end)$/, "inset")
    .replace(/(^|-)(min-|max-)?(width|height|inline-size|block-size)$/, "$1$2size")
    .replace(/^border-(top|bottom|start|end)-(left|right|start|end)-radius$/, "border-radius")
    .replace(/-(top|right|bottom|left|block-start|block-end|inline-start|inline-end)(-|$)/, "$2")
    .replace(/-(x|y|block|inline)$/, "");
}
