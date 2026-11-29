// Derives the part of the restore that puts standard properties back to what
// Proton's rules give them, from Firefox 161's own stylesheets.
//
// A rule that holds only with Nova cannot be switched off from a user
// stylesheet, and what its elements had without it is whatever the rest of
// Firefox's rules say. So each such declaration is undone with `revert`,
// which leaves the element what Firefox's built-in sheets give it, and above
// that every declaration Proton makes of the same property is stated again,
// for those elements only and in Proton's order. Elements that only Proton
// has a rule for get the same replay.
//
// `revert` also undoes rules that were never read, and an important
// declaration of a user stylesheet beats what scripts set on an element. So
// nothing else is touched: not what both designs declare alike, not kinds of
// element that were absent when the sheets were probed, and not elements
// for which one of Proton's rules cannot be stated here.

import {
  type Declared,
  type Line,
  readDeclarations,
  reduceWrappers,
  tokensIn,
  writeRules,
} from "./declarations.ts";
import {
  isCompound,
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
    /** Declarations in the stylesheet that undo one of Nova's, counted once for each selector. */
    readonly cancelling: number;
    /** Declarations in the stylesheet that state one of Proton's again, counted likewise. */
    readonly replayed: number;
    /** Declarations that Nova and Proton make alike in sheets of their own, and that are left be. */
    readonly alike: number;
    /** Declarations that depend on the pref and could not be carried over. */
    readonly unsupported: readonly { url: string; selector: string; reason: string }[];
    /**
     * Declarations of Proton's that a user stylesheet cannot state. Their
     * elements keep Nova's rules for these properties.
     */
    readonly leftAlone: readonly { url: string; selector: string; declaration: string }[];
    /** Declarations in which a construct that user stylesheets lack was replaced. */
    readonly substituted: readonly { url: string; selector: string; declaration: string }[];
    /**
     * Declarations that take a token which may hold a reserved colour, and
     * are stated once more for each such colour, under a query for it.
     */
    readonly queried: readonly { url: string; selector: string; declaration: string }[];
    /**
     * Selectors for the elements that are kept out of a group of properties
     * so that those queries are right: elements that declare the token
     * themselves, and the root element where a queried rule could be about it.
     */
    readonly keptOutForQueries: readonly string[];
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
}

const kindOf = (tree: Tree) => (tree === "document" ? "document" : "shadow");

export function derivePropertyRestore(
  occurrences: readonly SheetOccurrence[],
  probed: Pick<SheetProbe, "documentUrl" | "longhands" | "reservedColors"> & Reach,
): PropertyRestore {
  const { documentUrl, longhands, reservedColors } = probed;
  // Read every declaration of a standard property that Firefox knows, and
  // every declaration of a token, which a property's value may take.
  const { declared, layers: originalLayers } = readDeclarations(
    occurrences,
    (prop) => prop.startsWith("--") || prop in longhands,
  );
  const read: Stated[] = [];
  const tokenDeclarations: TokenDeclaration[] = [];
  for (const each of declared) {
    if (each.prop.startsWith("--")) {
      tokenDeclarations.push({
        token: each.prop,
        value: each.value.trim(),
        subjects: each.subjects,
        nameable: each.inexpressible.length === 0,
      });
    } else {
      const reached = each.inexpressible.flatMap(({ part }) =>
        reachedBy(part, each.occurrence.tree),
      );
      read.push({ ...each, reached });
    }
  }

  // Firefox imports some sheets under the pref and their counterparts under
  // its opposite. Much of what they declare is the same, and Nova changes
  // nothing by it. Such a pair is taken as one declaration that holds either
  // way: Nova's is left be, and Proton's is like any other of Proton's.
  const { stated, alike } = pairAlike(read);
  const unsupported = new Map<string, { url: string; selector: string; reason: string }>();
  for (const each of stated) {
    if (!each.sides.depends) continue;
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
  for (const { prop } of stated) {
    const set = longhandsOf(prop);
    if (set.length > 100) throw new Error(`The property ${prop} is not modelled.`);
    for (const longhand of set) {
      join(longhand, set[0] as string);
      join(longhand, `any:${directionless(longhand)}`);
    }
  }
  const groupOf = (prop: string) => find(longhandsOf(prop)[0] as string);

  // What depends on the pref, and so which elements need which properties put back.
  const touched = new Map<string, Map<string, { subject: Subject; tree: Tree }>>();
  for (const each of stated) {
    if (!each.sides.depends) continue;
    if (each.unmodelled) {
      throw new Error(
        `A property depends on the Nova pref inside ${each.unmodelled}, which is not modelled (${each.occurrence.url}).`,
      );
    }
    const group = groupOf(each.prop);
    const known = touched.get(group) ?? new Map();
    touched.set(group, known);
    for (const subject of each.subjects) {
      known.set(`${kindOf(each.occurrence.tree)}\n${subject.base}\n${subject.pseudo}`, {
        subject,
        tree: each.occurrence.tree,
      });
    }
  }

  const CANCEL = "yesterfox-properties-cancel";
  const layerName = (tree: Tree, original: string | undefined, important = false) =>
    `yesterfox-properties-${important ? "important-" : ""}${kindOf(tree)}-${original ?? "unlayered"}`;

  const { kinds, apart } = reachable(probed);
  const inDocument = `:where(${IN_DOCUMENT})${kinds}${apart}`;
  const inTree = (tree: Tree) => (tree === "document" ? inDocument : "");

  // What a user stylesheet cannot say as Firefox's own sheets do:
  // - `env()` gives nothing there for the names Firefox keeps to itself.
  //   `env(hairline)` is one device pixel, taken here as one CSS pixel, which
  //   is too thick on denser displays.
  // - A reserved colour keyword is invalid in a declaration that also uses
  //   `var()`, whether it is written there or arrives through a token.
  // A declaration of Proton's that cannot be stated would be missing from the
  // replay, so its elements are kept out of the replay of its properties
  // altogether and stay as Nova has them.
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
   * the token is such a keyword or free of one, and elements that declare
   * the token themselves, and the root element, are kept out (`declaring`).
   */
  const statementsFor = (each: Stated): Statement | undefined => {
    const value = each.value.replace(/env\(\s*hairline\s*\)/g, "1px");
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
  for (const each of stated) {
    if (!each.sides.proton) continue;
    const group = groupOf(each.prop);
    if (!touched.has(group)) continue;
    const statement = statementsFor(each);
    const unstatable = statement === undefined && each.subjects.length > 0;
    if (unstatable && each.sides.depends) {
      throw new Error(
        `A declaration that depends on the Nova pref cannot be stated in a user stylesheet: ${each.prop}: ${each.value} (${each.occurrence.url}).`,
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
  // all, once for each layer and group of properties. Rules for different
  // groups never compete, so only the order within a group has to be kept.
  const nested = new Map<string, Map<string, { parent: string; lines: Line[] }>>();
  const nest = (layer: string, group: string, parent: string, line: Line) => {
    const rules = nested.get(layer) ?? new Map<string, { parent: string; lines: Line[] }>();
    nested.set(layer, rules);
    const key = `${group}\n${parent}`;
    const rule = rules.get(key) ?? { parent, lines: [] };
    rules.set(key, rule);
    rule.lines.push(line);
  };

  // Whatever Nova applies differently is undone wherever Nova applies it. If
  // Proton applies it too, under conditions of its own, the replay says so.
  let cancelling = 0;
  for (const each of stated) {
    if (!each.sides.depends || !each.sides.nova) continue;
    const wrappers = reduceWrappers(each.wrappers, true);
    if (!wrappers) continue;
    const group = groupOf(each.prop);
    for (const subject of each.subjects) {
      cancelling++;
      const parent = `${each.occurrence.tree === "document" ? inDocument : `:where(*)${apart}`}${except(group, subject.pseudo)}`;
      nest(CANCEL, group, parent, {
        wrappers,
        selector: `${subject.base}&${subject.tail}`,
        declaration: `${each.prop}: revert !important`,
      });
    }
  }

  // Proton's declarations are stated again for the elements concerned only.
  let replayed = 0;
  const substituted: Stated[] = [];
  const queried: Stated[] = [];
  const replay = (each: Stated) => {
    const wrappers = reduceWrappers(each.wrappers, false);
    const group = groupOf(each.prop);
    const known = touched.get(group);
    const statement = statementsFor(each);
    if (!wrappers || !known || statement === undefined) return;
    const { value, variants } = statement;
    const layer = layerName(each.occurrence.tree, each.layer, each.important);
    let written = 0;
    for (const subject of each.subjects) {
      const coinciding = [...known.values()].filter((other) => mayCoincide(subject, other.subject));
      for (const kind of new Set(coinciding.map((other) => kindOf(other.tree)))) {
        // The elements concerned: those of the group with this pseudo-element, in this kind of tree.
        const among = [...known.values()]
          .filter((other) => kindOf(other.tree) === kind && other.subject.pseudo === subject.pseudo)
          .map((other) => other.subject.base);
        const parent = `:where(${among.join(",\n")})${kind === "document" ? inDocument : apart}${except(group, subject.pseudo)}`;
        const own = kind === "document" ? "" : inTree(each.occurrence.tree);
        const selector = `${subject.base}&${own}${subject.tail}`;
        nest(layer, group, parent, {
          wrappers,
          selector,
          declaration: `${each.prop}: ${value} !important`,
        });
        for (const variant of variants) {
          nest(layer, group, parent, {
            wrappers: [...wrappers, { name: "container", params: variant.query }],
            selector,
            declaration: `${each.prop}: ${variant.value} !important`,
          });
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
    replayed += written;
    if (value !== each.value) substituted.push(each);
    if (variants.length > 0) queried.push(each);
  };
  const proton = stated.filter((each) => each.sides.proton);
  for (const each of proton) if (each.occurrence.tree !== "document") replay(each);
  for (const each of proton) if (each.occurrence.tree === "document") replay(each);

  // Among a user stylesheet's important declarations Firefox lets a later
  // layer win. Firefox's normal declarations go from its first layer to
  // unlayered rules, a shadow tree's below those of the tree around it; its
  // important declarations take precedence the other way round throughout.
  const normal = [{ hosts: [] }, "document" as const].flatMap((tree) =>
    [...originalLayers, undefined].map((original) => ({ tree, original })),
  );
  const order = [
    CANCEL,
    ...normal.map(({ tree, original }) => layerName(tree, original)),
    ...normal.toReversed().map(({ tree, original }) => layerName(tree, original, true)),
  ].filter((layer) => nested.has(layer));

  let css = "";
  for (const layer of order) {
    for (const { parent, lines } of nested.get(layer)?.values() ?? []) {
      css += `@layer ${layer} {\n${parent} {\n${writeRules(lines)}}\n}\n`;
    }
  }
  return {
    namespaces: namespacesOf(occurrences),
    layers: order,
    css: `@-moz-document url("${documentUrl}") {\n${css}}\n`,
    report: {
      cancelling,
      replayed,
      alike,
      unsupported: [...unsupported.values()],
      leftAlone: [...leftAlone.values()].flat().map(describe),
      substituted: substituted.map(describe),
      queried: queried.map(describe),
      keptOutForQueries: [...keptOutForQueries].sort(),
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

const describe = (each: Stated) => ({
  url: each.occurrence.url,
  selector: each.selector,
  declaration: `${each.prop}: ${each.value}`,
});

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
 * Pairs each declaration that holds only with Nova with one that holds only
 * with Proton and is the same in every other respect. Nova's is dropped and
 * Proton's is taken to hold either way.
 */
function pairAlike(read: readonly Stated[]): { stated: Stated[]; alike: number } {
  const identity = (each: Stated, novaEnabled: boolean) =>
    JSON.stringify([
      each.occurrence.tree,
      each.layer,
      each.selector,
      each.prop,
      each.value,
      each.important,
      each.unmodelled,
      reduceWrappers(each.wrappers, novaEnabled),
    ]);
  const ofProton = new Map<string, Stated[]>();
  for (const each of read) {
    if (each.sides.nova || !each.sides.proton) continue;
    const id = identity(each, false);
    ofProton.set(id, [...(ofProton.get(id) ?? []), each]);
  }
  const paired = new Set<Stated>();
  for (const each of read) {
    if (!each.sides.nova || each.sides.proton) continue;
    const twin = ofProton.get(identity(each, true))?.shift();
    if (twin) paired.add(each).add(twin);
  }
  const stated = read.flatMap((each) => {
    if (!paired.has(each)) return [each];
    return each.sides.nova ? [] : [{ ...each, sides: { ...each.sides, depends: false } }];
  });
  return { stated, alike: paired.size / 2 };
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
