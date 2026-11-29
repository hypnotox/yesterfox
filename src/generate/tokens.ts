// Derives the part of the restore that puts design tokens (CSS custom
// properties) back to their Proton values, from Firefox 161's own stylesheets.
//
// The method is replay. For every token that some rule sets differently
// depending on the Nova pref, Nova's own declarations are cancelled and
// Proton's are stated again as Firefox wrote them: same selectors, same
// order, same other conditions. Being important declarations of a user
// stylesheet they win over everything in Firefox's sheets, and among
// themselves they are ordered as in Proton, so Proton's winner wins again.

import postcss, { type AtRule, type ChildNode, type Declaration, type Rule } from "postcss";
import { mentionsNova, reduceNovaCondition } from "./condition.ts";
import {
  EVERY_TREE,
  expressSelector,
  flattenNested,
  type Reach,
  restrictToReachable,
  subjectOf,
} from "./selectors.ts";
import { namespacesOf, type SheetOccurrence, type Tree } from "./sheets.ts";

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
// - what Firefox itself marked important.
// The layers for what is handed back to parts that are left to Nova. Their
// rules are for other elements than those of the layers above.
const APART = "yesterfox-apart";
const APART_NONE = `${APART}-none`;
const apartLayer = (onRoot: boolean, original: string | undefined) =>
  `${APART}-${onRoot ? "root" : "between"}-${original ?? "unlayered"}`;
const CANCEL = "yesterfox-cancel";
const IMPORTANT = "yesterfox-important";
const kindOf = (tree: Tree) => (tree === "document" ? "document" : "shadow");
const layerName = (tree: Tree, original: string | undefined) =>
  `yesterfox-${kindOf(tree)}-${original ?? "unlayered"}`;

// At-rules whose content is carried over, and at-rules that hold nothing to carry over.
const CONTAINERS = new Set(["media", "layer", "supports", "container"]);
const IGNORED = new Set([
  "charset",
  "counter-style",
  "font-face",
  "font-feature-values",
  "font-palette-values",
  "import",
  "keyframes",
  "namespace",
  "page",
  "position-try",
  "property",
  "view-transition",
]);

type Side = "nova" | "proton" | "both";

/**
 * Whether something under these conditions applies with Nova on, with Nova
 * off, or both. Throws if it applies in both cases but under different
 * further conditions, as under `a or nova`, which cannot be told apart here.
 */
function sideOf(conditions: readonly string[]): Side {
  const reduced = conditions.map((condition) => ({
    on: reduceNovaCondition(condition, true),
    off: reduceNovaCondition(condition, false),
  }));
  const on = reduced.every((each) => each.on !== "never");
  const off = reduced.every((each) => each.off !== "never");
  if (on && off && reduced.some((each) => JSON.stringify(each.on) !== JSON.stringify(each.off))) {
    throw new Error(
      `A token is set under a condition that is not modelled: ${conditions.join(" & ")}`,
    );
  }
  if (!off) return "nova";
  return on ? "both" : "proton";
}

function conditionsOf(declaration: Declaration, occurrence: SheetOccurrence): string[] {
  const conditions = [...occurrence.importConditions];
  for (let node = declaration.parent; node; node = node.parent as typeof node) {
    if (node.type === "atrule" && (node as AtRule).name === "media") {
      conditions.push((node as AtRule).params);
    }
  }
  return conditions.filter(mentionsNova);
}

function layerOf(declaration: Declaration): string | undefined {
  let found: string | undefined;
  for (let node = declaration.parent; node; node = node.parent as typeof node) {
    if (node.type === "atrule" && (node as AtRule).name === "layer") {
      const name = (node as AtRule).params.trim();
      if (found !== undefined || !/^[\w-]+$/.test(name)) {
        throw new Error(`Nested or unnamed cascade layers are not modelled: @layer ${name}`);
      }
      found = name;
    }
  }
  return found;
}

const isToken = (declaration: Declaration) => declaration.prop.startsWith("--");

/**
 * Drops a declaration that a later one in the same run of declarations
 * overrides. Taking a rule out of a condition can put two declarations of one
 * token side by side, of which Firefox keeps the later.
 */
function withoutOverridden(nodes: ChildNode[]): ChildNode[] {
  return nodes.filter((node, index) => {
    if (node.type !== "decl") return true;
    for (const later of nodes.slice(index + 1)) {
      if (later.type !== "decl") return true;
      if (later.prop === node.prop) return false;
    }
    return true;
  });
}

export function deriveTokenRestore(
  occurrences: readonly SheetOccurrence[],
  reach: Reach = { elementKinds: [], unprobedHosts: [], builtDifferently: [] },
): TokenRestore {
  // Cancelling a token with `inherit` also takes it from an element that got
  // it from a sheet that was never read, so the document's rules are
  // restricted to the elements the restore may reach.
  // Which tokens depend on the pref, in either direction, and Firefox's layers in order.
  const wanted = new Set<string>();
  const declaredByProton = new Set<string>();
  const originalLayers: string[] = [];
  const importantIn = new Map<string, Set<string>>();
  for (const occurrence of occurrences) {
    occurrence.root.walkAtRules("layer", (rule) => {
      for (const name of postcss.list.comma(rule.params)) {
        if (!originalLayers.includes(name)) originalLayers.push(name);
      }
    });
    occurrence.root.walkDecls((declaration) => {
      if (!isToken(declaration)) return;
      const side = sideOf(conditionsOf(declaration, occurrence));
      if (side !== "both") wanted.add(declaration.prop);
      if (side !== "nova") declaredByProton.add(declaration.prop);
    });
  }
  // What Firefox marked important is all put in one layer, in source order.
  // Firefox orders its own important declarations by layer and by tree the
  // other way round, so that is only right while none of them compete.
  for (const occurrence of occurrences) {
    occurrence.root.walkDecls((declaration) => {
      if (!declaration.important || !wanted.has(declaration.prop)) return;
      const layers = importantIn.get(declaration.prop) ?? new Set();
      importantIn.set(declaration.prop, layers.add(layerOf(declaration) ?? ""));
      if (layers.size > 1) {
        throw new Error(
          `${declaration.prop} is marked important in several layers, which is not modelled.`,
        );
      }
    });
  }

  // A rule for the inside of a shadow tree is no loss if the document loads
  // the same sheet: its copy there is carried over and applies in every tree.
  const documentUrls = new Set(
    occurrences.filter((occurrence) => occurrence.tree === "document").map((o) => o.url),
  );
  const unsupported = new Map<string, Unsupported>();
  const substituted = new Set<string>();
  // Copies of declarations that hold only under one value of the pref. A rule
  // that cannot be carried over is a loss only if it has one: what Firefox
  // sets whatever the pref says still applies by itself.
  const dependsOnPref = new WeakSet<ChildNode>();
  const holdsDependent = (node: ChildNode): boolean =>
    dependsOnPref.has(node) || ("nodes" in node && (node.nodes ?? []).some(holdsDependent));

  /**
   * Copies the rules of one sheet, keeping only what `keep` returns for each
   * declaration, with the Nova pref taken as `novaEnabled` and Firefox's
   * layers removed.
   */
  const copy = (
    occurrence: SheetOccurrence,
    novaEnabled: boolean,
    keep: (declaration: Declaration) => Declaration | undefined,
  ): ChildNode[] => {
    const copyNode = (node: ChildNode, nested: boolean): ChildNode[] => {
      if (node.type === "decl") {
        const kept = keep(node);
        return kept ? [kept] : [];
      }
      if (node.type === "rule") {
        const children = withoutOverridden(node.nodes.flatMap((child) => copyNode(child, true)));
        if (children.length === 0) return [];
        const expressed = expressSelector(node.selector, occurrence.tree, nested);
        for (const { part, reason } of expressed.unsupported) {
          const covered =
            reason === EVERY_TREE &&
            occurrence.tree !== "document" &&
            documentUrls.has(occurrence.url);
          if (covered || !children.some(holdsDependent)) continue;
          unsupported.set(`${occurrence.url}\n${part}`, {
            url: occurrence.url,
            selector: part,
            reason,
          });
        }
        if (expressed.selector === undefined) return [];
        const rule: Rule = node.clone({
          selector: restrictToReachable(expressed.selector, reach, occurrence.tree !== "document"),
        });
        rule.removeAll();
        rule.append(children);
        return [rule];
      }
      if (node.type !== "atrule" || !node.nodes || IGNORED.has(node.name)) return [];
      const children = withoutOverridden(node.nodes.flatMap((child) => copyNode(child, nested)));
      if (!CONTAINERS.has(node.name)) {
        if (children.length === 0) return [];
        throw new Error(`Tokens inside @${node.name} are not modelled (${occurrence.url}).`);
      }
      if (children.length === 0 || node.name === "layer") return children;
      let params = node.params;
      if (node.name === "media" && mentionsNova(params)) {
        const reduced = reduceNovaCondition(params, novaEnabled);
        if (reduced === "never") return [];
        if (reduced === "always") return children;
        params = reduced.remaining;
      }
      const wrapper = node.clone({ params });
      wrapper.removeAll();
      wrapper.append(children);
      return [wrapper];
    };

    let nodes = occurrence.root.nodes.flatMap((node) => copyNode(node, false));
    for (const condition of [...occurrence.importConditions].reverse()) {
      if (nodes.length === 0) break;
      const reduced = reduceNovaCondition(condition, novaEnabled);
      if (reduced === "never") return [];
      if (reduced !== "always") {
        nodes = [postcss.atRule({ name: "media", params: reduced.remaining, nodes })];
      }
    }
    return nodes;
  };

  const out = postcss.root();
  const usedLayers = new Set<string>();
  const importantTrees = new Map<string, Set<string>>();
  const emit = (layer: string, occurrence: SheetOccurrence, nodes: ChildNode[]) => {
    if (nodes.length === 0) return;
    usedLayers.add(layer);
    const block = postcss.atRule({ name: "layer", params: layer, nodes });
    out.append(postcss.comment({ text: ` ${occurrence.url} ` }));
    out.append(block);
    if (layer !== IMPORTANT) return;
    block.walkDecls((declaration) => {
      const trees = importantTrees.get(declaration.prop) ?? new Set();
      importantTrees.set(declaration.prop, trees.add(kindOf(occurrence.tree)));
      if (trees.size > 1) {
        throw new Error(
          `${declaration.prop} is marked important in the document and in a shadow tree, which is not modelled.`,
        );
      }
    });
  };

  for (const occurrence of occurrences) {
    // Nova's own declarations give way to whatever the element would inherit.
    emit(
      CANCEL,
      occurrence,
      copy(occurrence, true, (declaration) => {
        if (!isToken(declaration)) return undefined;
        if (sideOf(conditionsOf(declaration, occurrence)) !== "nova") return undefined;
        const cancelling = declaration.clone({ value: "inherit", important: true });
        dependsOnPref.add(cancelling);
        return cancelling;
      }),
    );
  }

  const replay = (occurrence: SheetOccurrence, layer: string, wants: (d: Declaration) => boolean) =>
    emit(
      layer,
      occurrence,
      copy(occurrence, false, (declaration) => {
        if (!isToken(declaration) || !wanted.has(declaration.prop)) return undefined;
        const side = sideOf(conditionsOf(declaration, occurrence));
        if (side === "nova" || !wants(declaration)) return undefined;
        // `env(hairline)` is one device pixel and exists only in Firefox's own
        // sheets. On a display with one device pixel per CSS pixel Firefox
        // computes it to `1.0px`; on denser displays this is too thick.
        const value = declaration.value.replace(/env\(\s*hairline\s*\)/g, "1.0px");
        if (value !== declaration.value) substituted.add(declaration.prop);
        const stated = declaration.clone({ value, important: true });
        if (side === "proton") dependsOnPref.add(stated);
        return stated;
      }),
    );
  const shadowFirst = [
    ...occurrences.filter((occurrence) => occurrence.tree !== "document"),
    ...occurrences.filter((occurrence) => occurrence.tree === "document"),
  ];
  for (const occurrence of shadowFirst) {
    for (const original of [...originalLayers, undefined]) {
      replay(
        occurrence,
        layerName(occurrence.tree, original),
        (declaration) => !declaration.important && layerOf(declaration) === original,
      );
    }
  }
  for (const occurrence of shadowFirst) {
    replay(occurrence, IMPORTANT, (declaration) => declaration.important === true);
  }
  // A part of the window that script builds differently keeps Nova's rules,
  // and they expect Nova's tokens. Tokens are inherited, so what the elements
  // around the part are given back would reach it, and so would every token
  // that takes its value from one of those, since a token is worked out where
  // it is declared. The root of the part is therefore given what Nova
  // declares, for all these tokens, on the elements it is inside of, in
  // Nova's order: first what is declared on the root element, then what is
  // declared on an element in between, which is nearer. A token that only
  // Proton declares is taken from it first.
  const follows = tokensFollowing(occurrences, wanted);
  let handedBack = 0;
  if (reach.builtDifferently.length > 0) {
    const parts = `:is(${reach.builtDifferently.join(", ")})`;
    const ofProton = new Set<string>();
    for (const occurrence of occurrences) {
      const byLayer = new Map<string, ChildNode[]>();
      occurrence.root.walkDecls((declaration) => {
        if (!isToken(declaration) || !follows.has(declaration.prop)) return;
        if (sideOf(conditionsOf(declaration, occurrence)) === "proton") {
          ofProton.add(declaration.prop);
          return;
        }
        if (occurrence.tree !== "document") return;
        for (const onRoot of [true, false]) {
          const node = aroundPart(declaration, occurrence, parts, onRoot);
          if (!node) continue;
          const layer = apartLayer(
            onRoot,
            declaration.important ? "important" : layerOf(declaration),
          );
          byLayer.set(layer, [...(byLayer.get(layer) ?? []), node]);
          handedBack++;
        }
      });
      for (const [layer, nodes] of byLayer) emit(layer, occurrence, nodes);
    }
    const [first] = occurrences;
    if (ofProton.size > 0 && first) {
      const nodes = [...ofProton]
        .sort()
        .map((prop) => postcss.decl({ prop, value: "initial", important: true }));
      emit(APART_NONE, first, [postcss.rule({ selector: parts, nodes })]);
    }
  }

  // Count what is in the stylesheet, not what was looked at on the way.
  let cancelling = 0;
  let replayed = 0;
  const restored = new Set<string>();
  out.walkAtRules("layer", (layer) => {
    if (layer.params.startsWith(APART)) return;
    layer.walkDecls((declaration) => {
      if (layer.params === CANCEL) cancelling++;
      else {
        replayed++;
        restored.add(declaration.prop);
      }
    });
  });

  const order = [
    CANCEL,
    ...[...originalLayers, undefined].map((original) => layerName({ hosts: [] }, original)),
    ...[...originalLayers, undefined].map((original) => layerName("document", original)),
    IMPORTANT,
    APART_NONE,
    ...[true, false].flatMap((onRoot) =>
      [...originalLayers, undefined, "important"].map((original) => apartLayer(onRoot, original)),
    ),
  ];
  return {
    namespaces: namespacesOf(occurrences),
    layers: order.filter((layer) => usedLayers.has(layer)),
    css: out.toString(),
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
function tokensFollowing(
  occurrences: readonly SheetOccurrence[],
  tokens: ReadonlySet<string>,
): Set<string> {
  const refersTo = new Map<string, Set<string>>();
  for (const occurrence of occurrences) {
    occurrence.root.walkDecls((declaration) => {
      if (!isToken(declaration)) return;
      const references = refersTo.get(declaration.prop) ?? new Set();
      refersTo.set(declaration.prop, references);
      for (const [, token] of declaration.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
        references.add(token as string);
      }
    });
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

/**
 * States a declaration of Nova's again for the parts of the window that are
 * left to Nova: the same declaration for those parts inside the elements
 * its rule is about, with the pref taken as on. `onRoot` picks the selectors
 * of the rule that are about the root element, or else all the others.
 */
function aroundPart(
  declaration: Declaration,
  occurrence: SheetOccurrence,
  parts: string,
  onRoot: boolean,
): ChildNode | undefined {
  const rules: Rule[] = [];
  const conditions: AtRule[] = [];
  for (
    let node = declaration.parent;
    node && node.type !== "root";
    node = node.parent as typeof node
  ) {
    if (node.type === "rule") rules.unshift(node as Rule);
    else if ((node as AtRule).name !== "layer") conditions.unshift(node as AtRule);
  }
  let selectors: string[] | undefined;
  for (const rule of rules) selectors = flattenNested(selectors, rule.selector);
  const around = (selectors ?? []).filter((selector) => {
    const subject = subjectOf(selector);
    return (
      subject.root === onRoot &&
      subject.tail === "" &&
      expressSelector(selector, occurrence.tree, false).selector !== undefined
    );
  });
  if (around.length === 0) return undefined;
  const value = declaration.value.replace(/env\(\s*hairline\s*\)/g, "1.0px");
  let node: ChildNode = postcss.rule({
    selector: around.map((selector) => `${selector} ${parts}`).join(", "),
    nodes: [declaration.clone({ value, important: true })],
  });
  const wrap = (name: string, params: string) => {
    node = postcss.atRule({ name, params, nodes: [node] });
  };
  for (const condition of conditions.reverse()) {
    if (!CONTAINERS.has(condition.name)) {
      throw new Error(`Tokens inside @${condition.name} are not modelled (${occurrence.url}).`);
    }
    if (condition.name !== "media" || !mentionsNova(condition.params)) {
      wrap(condition.name, condition.params);
      continue;
    }
    const reduced = reduceNovaCondition(condition.params, true);
    if (reduced === "never") return undefined;
    if (reduced !== "always") wrap("media", reduced.remaining);
  }
  for (const condition of [...occurrence.importConditions].reverse()) {
    const reduced = reduceNovaCondition(condition, true);
    if (reduced === "never") return undefined;
    if (reduced !== "always") wrap("media", reduced.remaining);
  }
  return node;
}
