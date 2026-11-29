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
import { EVERY_TREE, expressSelector } from "./selectors.ts";
import type { SheetOccurrence, Tree } from "./sheets.ts";

export interface Unsupported {
  readonly url: string;
  readonly selector: string;
  readonly reason: string;
}

export interface TokenRestore {
  /** The cascade layers the rules use, from lowest priority to highest. */
  readonly layers: readonly string[];
  readonly css: string;
  readonly report: {
    /** How many tokens are put back. */
    readonly tokens: number;
    /** Tokens that only Nova declares; they are cancelled and have no Proton value. */
    readonly novaOnly: readonly string[];
    readonly cancelled: number;
    readonly replayed: number;
    /** Rules that could not be carried over, so their tokens are not restored there. */
    readonly unsupported: readonly Unsupported[];
    /** Values in which a construct that user stylesheets lack was replaced. */
    readonly substituted: readonly string[];
  };
}

// Among important declarations of a user stylesheet, Firefox lets a later
// layer win, so these run from lowest priority to highest:
// - what cancels Nova's declarations, so that anything Proton says wins;
// - shadow trees' own rules, which the rules of the tree around them beat;
// - the document's rules, in Firefox's layers and then outside any layer;
// - what Firefox itself marked important.
const CANCEL = "yesterfox-cancel";
const IMPORTANT = "yesterfox-important";
const layerName = (tree: Tree, original: string | undefined) =>
  `yesterfox-${tree === "document" ? "document" : "shadow"}-${original ?? "unlayered"}`;

type Side = "nova" | "proton" | "both";

/** Whether something under these conditions applies with Nova on, with Nova off, or both. */
function sideOf(conditions: readonly string[]): Side {
  const applies = (novaEnabled: boolean) =>
    conditions.every((condition) => reduceNovaCondition(condition, novaEnabled) !== "never");
  if (!applies(false)) return "nova";
  return applies(true) ? "both" : "proton";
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
const idOf = (occurrence: SheetOccurrence) =>
  [occurrence.url, ...occurrence.importConditions].join("\n");

/** A sheet that applies twice in one tree only counts where it applies last. */
function lastOfEach(occurrences: readonly SheetOccurrence[]): SheetOccurrence[] {
  const kindOf = (occurrence: SheetOccurrence) =>
    `${occurrence.tree === "document" ? "document" : "shadow"}\n${idOf(occurrence)}`;
  const last = new Map(occurrences.map((occurrence, index) => [kindOf(occurrence), index]));
  return occurrences.filter((occurrence, index) => last.get(kindOf(occurrence)) === index);
}

export function deriveTokenRestore(allOccurrences: readonly SheetOccurrence[]): TokenRestore {
  const occurrences = lastOfEach(allOccurrences);

  // Which tokens depend on the pref, in either direction, and Firefox's layers in order.
  const wanted = new Set<string>();
  const declaredByProton = new Set<string>();
  const originalLayers: string[] = [];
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

  // A rule for the inside of a shadow tree is no loss if the document loads
  // the same sheet: its copy there is carried over and applies in every tree.
  const documentUrls = new Set(
    occurrences.filter((occurrence) => occurrence.tree === "document").map((o) => o.url),
  );
  const unsupported = new Map<string, Unsupported>();
  const substituted = new Set<string>();
  let cancelled = 0;
  let replayed = 0;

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
        const children = node.nodes.flatMap((child) => copyNode(child, true));
        if (children.length === 0) return [];
        const expressed = expressSelector(node.selector, occurrence.tree, nested);
        for (const { part, reason } of expressed.unsupported) {
          const covered =
            reason === EVERY_TREE &&
            occurrence.tree !== "document" &&
            documentUrls.has(occurrence.url);
          if (covered) continue;
          unsupported.set(`${occurrence.url}\n${part}`, {
            url: occurrence.url,
            selector: part,
            reason,
          });
        }
        if (expressed.selector === undefined) return [];
        const rule: Rule = node.clone({ selector: expressed.selector });
        rule.removeAll();
        rule.append(children);
        return [rule];
      }
      if (node.type !== "atrule" || !node.nodes) return [];
      if (!["media", "layer", "supports", "container"].includes(node.name)) return [];
      const children = node.nodes.flatMap((child) => copyNode(child, nested));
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
  const emit = (layer: string, occurrence: SheetOccurrence, nodes: ChildNode[]) => {
    if (nodes.length === 0) return;
    usedLayers.add(layer);
    out.append(postcss.comment({ text: ` ${occurrence.url} ` }));
    out.append(postcss.atRule({ name: "layer", params: layer, nodes }));
  };

  for (const occurrence of occurrences) {
    // Nova's own declarations give way to whatever the element would inherit.
    emit(
      CANCEL,
      occurrence,
      copy(occurrence, true, (declaration) => {
        if (!isToken(declaration)) return undefined;
        if (sideOf(conditionsOf(declaration, occurrence)) !== "nova") return undefined;
        cancelled++;
        return declaration.clone({ value: "inherit", important: true });
      }),
    );
  }

  const replay = (occurrence: SheetOccurrence, layer: string, wants: (d: Declaration) => boolean) =>
    emit(
      layer,
      occurrence,
      copy(occurrence, false, (declaration) => {
        if (!isToken(declaration) || !wanted.has(declaration.prop)) return undefined;
        if (sideOf(conditionsOf(declaration, occurrence)) === "nova") return undefined;
        if (!wants(declaration)) return undefined;
        replayed++;
        // `env(hairline)` is one device pixel, and exists only in Firefox's own sheets.
        const value = declaration.value.replace(/env\(\s*hairline\s*\)/g, "1px");
        if (value !== declaration.value)
          substituted.add(`${declaration.prop}: ${declaration.value}`);
        return declaration.clone({ value, important: true });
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

  const order = [
    CANCEL,
    ...[...originalLayers, undefined].map((original) => layerName({ hosts: [] }, original)),
    ...[...originalLayers, undefined].map((original) => layerName("document", original)),
    IMPORTANT,
  ];
  return {
    layers: order.filter((layer) => usedLayers.has(layer)),
    css: out.toString(),
    report: {
      tokens: wanted.size,
      novaOnly: [...wanted].filter((token) => !declaredByProton.has(token)).sort(),
      cancelled,
      replayed,
      unsupported: [...unsupported.values()],
      substituted: [...substituted],
    },
  };
}
