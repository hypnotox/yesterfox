// Derives the part of the restore that puts design tokens (CSS custom
// properties) back to their Proton values, from Firefox 161's own stylesheets.
//
// The method is replay. For every token that some rule sets differently
// depending on the Nova pref, Nova's own declarations are cancelled and
// Proton's are stated again as Firefox wrote them: same selectors, same
// order, same other conditions. Being important declarations of a user
// stylesheet they win over everything in Firefox's sheets, and among
// themselves they are ordered as in Proton, so Proton's winner wins again.
//
// They would also beat what an installed theme sets: Firefox puts a theme's
// colours into the root element's style attribute, which beats Firefox's own
// declarations but not important ones of a user stylesheet. So every
// declaration on the root element gives way to a value of its token there,
// unless Firefox marks it important and it beats that style anyway.

import {
  type Declared,
  type Line,
  readDeclarations,
  reduceWrappers,
  replayLayers,
  tokensIn,
  withoutHairline,
  writeRules,
} from "./declarations.ts";
import { EVERY_TREE, type Reach, restrictToReachable, type Subject } from "./selectors.ts";
import { namespacesOf, type SheetOccurrence } from "./sheets.ts";

export interface Unsupported {
  readonly url: string;
  readonly selector: string;
  readonly reason: string;
}

export interface TokenRestore {
  /** Namespace prefixes that the selectors use, with their URLs. */
  readonly namespaces: Readonly<Record<string, string>>;
  /** The cascade layers the rules use, from lowest priority to highest. */
  readonly layers: readonly string[];
  readonly css: string;
  /**
   * Every token the rules bear on: those put back, those only Nova has, and
   * those that take their value from one of these.
   */
  readonly tokens: readonly string[];
  readonly report: {
    /** How many tokens have a Proton declaration stated again. */
    readonly restored: number;
    /** Tokens that only Nova declares; they are cancelled and have no Proton value. */
    readonly novaOnly: readonly string[];
    /** Declarations in the stylesheet that cancel one of Nova's. */
    readonly cancelling: number;
    /** Declarations in the stylesheet that state one of Proton's again. */
    readonly replayed: number;
    /** Rules with a declaration that depends on the pref and could not be carried over. */
    readonly unsupported: readonly Unsupported[];
    /** Tokens in whose value a construct that user stylesheets lack was replaced. */
    readonly substituted: readonly string[];
    /** Declarations of Nova's stated again for the parts of the window that are left to Nova. */
    readonly handedBack: number;
  };
}

// Among important declarations of a user stylesheet, Firefox lets a later
// layer win, so these run from lowest priority to highest:
// - what cancels Nova's declarations, so that anything Proton says wins;
// - shadow trees' own rules, which the rules of the tree around them beat;
// - the document's rules, in Firefox's layers and then outside any layer;
// - what Firefox itself marked important, the other way round throughout,
//   as Firefox orders its own important declarations.
// Then the layers for what is handed back to parts that are left to Nova.
// Their rules are for other elements than those of the layers above.
const APART = "yesterfox-apart";
const APART_NONE = `${APART}-none`;
const apartLayer = (onRoot: boolean, original: string | undefined, important = false) =>
  `${APART}-${onRoot ? "root" : "between"}-${important ? "important-" : ""}${original ?? "unlayered"}`;
const CANCEL = "yesterfox-cancel";

const isToken = (prop: string) => prop.startsWith("--");

/**
 * What keeps a rule on the root element from applying where the root's own
 * style sets the token: Firefox writes it as `--token: value;`. It adds no
 * specificity, so the rules keep Firefox's order.
 */
const unlessInline = (token: string) => `:where(:not([style*="${token}:"]))`;

/**
 * The selector of a declaration of `token` about `subject`, made to give way
 * to the root element's own style as Firefox's declaration does: only one
 * about the root element itself can lose to it, and only if Firefox does
 * not mark it important.
 */
const yieldingToInline = (subject: Subject, token: string, important: boolean) =>
  subject.root && subject.pseudo === "" && !important
    ? `${subject.base}${unlessInline(token)}${subject.tail}`
    : subject.base + subject.tail;

export function deriveTokenRestore(
  occurrences: readonly SheetOccurrence[],
  reach: Reach = { elementKinds: [], unprobedHosts: [], builtDifferently: [] },
): TokenRestore {
  const { declared, layers: originalLayers } = readDeclarations(occurrences, isToken);
  const layers = replayLayers("yesterfox", originalLayers);

  // The tokens that some declaration sets differently depending on the pref.
  const wanted = new Set(declared.filter((each) => each.sides.depends).map((each) => each.prop));
  const declaredByProton = new Set(
    declared.filter((each) => each.sides.proton).map((each) => each.prop),
  );
  for (const each of declared) {
    if (each.unmodelled && wanted.has(each.prop)) {
      throw new Error(
        `Tokens inside ${each.unmodelled} are not modelled (${each.occurrence.url}).`,
      );
    }
  }

  // A rule for the inside of a shadow tree is no loss if the document loads
  // the same sheet: its copy there is carried over and applies in every tree.
  const documentUrls = new Set(
    occurrences.filter((occurrence) => occurrence.tree === "document").map((o) => o.url),
  );
  const unsupported = new Map<string, Unsupported>();
  /** Notes the selectors of a declaration that depends on the pref and cannot be carried over. */
  const noteLoss = (each: Declared) => {
    const { url, tree } = each.occurrence;
    for (const { part, reason } of each.inexpressible) {
      const covered = reason === EVERY_TREE && tree !== "document" && documentUrls.has(url);
      if (!covered) unsupported.set(`${url}\n${part}`, { url, selector: part, reason });
    }
  };

  // Rules are written layer by layer, and within a layer sheet by sheet in
  // the order the sheets apply, which is the order Firefox decides by.
  const written = new Map<string, { occurrence: SheetOccurrence; lines: Line[] }[]>();
  const write = (layer: string, occurrence: SheetOccurrence, line: Line) => {
    const blocks = written.get(layer) ?? [];
    written.set(layer, blocks);
    let block = blocks.at(-1);
    if (block?.occurrence !== occurrence) {
      block = { occurrence, lines: [] };
      blocks.push(block);
    }
    block.lines.push(line);
  };
  // Cancelling a token with `inherit` also takes it from an element that got
  // it from a sheet that was never read, so the rules are restricted to the
  // elements the restore may reach.
  const selectorOf = (each: Declared) =>
    restrictToReachable(
      each.subjects
        .map((subject) => yieldingToInline(subject, each.prop, each.important))
        .join(", "),
      reach,
      each.occurrence.tree !== "document",
    );

  // Whatever Nova declares differently gives way, wherever Nova declares it,
  // to what the element would inherit.
  let cancelling = 0;
  for (const each of declared) {
    if (!each.sides.depends || !each.sides.nova) continue;
    const wrappers = reduceWrappers(each.wrappers, true);
    if (!wrappers) continue;
    noteLoss(each);
    if (each.subjects.length === 0) continue;
    cancelling++;
    write(CANCEL, each.occurrence, {
      wrappers,
      selector: selectorOf(each),
      declaration: `${each.prop}: inherit !important`,
    });
  }

  // Proton's declarations of those tokens are stated again as Firefox wrote
  // them: same selectors, same order, same other conditions.
  let replayed = 0;
  const restored = new Set<string>();
  const substituted = new Set<string>();
  for (const each of declared) {
    if (!wanted.has(each.prop) || !each.sides.proton) continue;
    const wrappers = reduceWrappers(each.wrappers, false);
    if (!wrappers) continue;
    if (each.sides.depends) noteLoss(each);
    if (each.subjects.length === 0) continue;
    const value = withoutHairline(each.value);
    if (value !== each.value) substituted.add(each.prop);
    replayed++;
    restored.add(each.prop);
    write(layers.nameOf(each.occurrence.tree, each.layer, each.important), each.occurrence, {
      wrappers,
      selector: selectorOf(each),
      declaration: `${each.prop}: ${value} !important`,
    });
  }

  // A part of the window that script builds differently keeps Nova's rules,
  // and they expect Nova's tokens. Tokens are inherited, so what the elements
  // around the part are given back would reach it, and so would every token
  // that takes its value from one of those, since a token is worked out where
  // it is declared. The root of the part is therefore given what Nova
  // declares, for all these tokens, on the elements it is inside of, in
  // Nova's order: first what is declared on the root element, then what is
  // declared on an element in between, which is nearer. A token that only
  // Proton declares is taken from it first. What the root's own style sets
  // reaches the part as it does with Nova.
  const follows = tokensFollowing(declared, wanted);
  let handedBack = 0;
  if (reach.builtDifferently.length > 0) {
    const parts = `:is(${reach.builtDifferently.join(", ")})`;
    const ofProton = new Set<string>();
    for (const each of declared) {
      if (!follows.has(each.prop)) continue;
      if (!each.sides.nova) {
        ofProton.add(each.prop);
        continue;
      }
      if (each.occurrence.tree !== "document") continue;
      const wrappers = reduceWrappers(each.wrappers, true);
      if (!wrappers) continue;
      for (const onRoot of [true, false]) {
        const around = each.subjects.filter(
          (subject) => subject.root === onRoot && subject.tail === "",
        );
        if (around.length === 0) continue;
        if (each.unmodelled) {
          throw new Error(
            `Tokens inside ${each.unmodelled} are not modelled (${each.occurrence.url}).`,
          );
        }
        handedBack++;
        write(apartLayer(onRoot, each.layer, each.important), each.occurrence, {
          wrappers,
          selector: around
            .map((subject) => `${yieldingToInline(subject, each.prop, each.important)} ${parts}`)
            .join(", "),
          declaration: `${each.prop}: ${withoutHairline(each.value)} !important`,
        });
      }
    }
    const [first] = occurrences;
    if (ofProton.size > 0 && first) {
      for (const prop of [...ofProton].sort()) {
        write(APART_NONE, first, {
          wrappers: [],
          selector: `:root${unlessInline(prop)} ${parts}`,
          declaration: `${prop}: initial !important`,
        });
      }
    }
  }

  // What is handed back is ordered by how near the declaring element is to
  // the part, which decides what the part inherits, and within that as
  // Firefox orders its declarations.
  const ofFirefox = [...originalLayers, undefined];
  const order = [
    CANCEL,
    ...layers.order,
    APART_NONE,
    ...[true, false].flatMap((onRoot) => [
      ...ofFirefox.map((original) => apartLayer(onRoot, original)),
      ...ofFirefox.toReversed().map((original) => apartLayer(onRoot, original, true)),
    ]),
  ].filter((layer) => written.has(layer));
  let css = "";
  for (const layer of order) {
    for (const { occurrence, lines } of written.get(layer) ?? []) {
      css += `/* ${occurrence.url} */\n@layer ${layer} {\n${writeRules(lines)}}\n`;
    }
  }
  return {
    namespaces: namespacesOf(occurrences),
    layers: order,
    css,
    tokens: [...follows].sort(),
    report: {
      restored: restored.size,
      novaOnly: [...wanted].filter((token) => !declaredByProton.has(token)).sort(),
      cancelling,
      replayed,
      unsupported: [...unsupported.values()],
      substituted: [...substituted].sort(),
      handedBack,
    },
  };
}

/** The given tokens and every token that takes its value from one of them, directly or not. */
function tokensFollowing(declared: readonly Declared[], tokens: ReadonlySet<string>): Set<string> {
  const refersTo = new Map<string, Set<string>>();
  for (const each of declared) {
    const references = refersTo.get(each.prop) ?? new Set();
    refersTo.set(each.prop, references);
    for (const token of tokensIn(each.value)) references.add(token);
  }
  const following = new Set(tokens);
  for (let grown = true; grown; ) {
    grown = false;
    for (const [token, references] of refersTo) {
      if (!following.has(token) && [...references].some((other) => following.has(other))) {
        following.add(token);
        grown = true;
      }
    }
  }
  return following;
}
