// One reading of Firefox's stylesheets for every part of the restore: each
// declaration with the selectors, conditions, and layer it stands under, and
// with what the Nova pref has to do with it. And one way of writing rules
// back out. The parts differ in what they make of the declarations, not in
// how they read them.

import postcss, { type ChildNode } from "postcss";
import { mentionsNova, reduceNovaCondition } from "./condition.ts";
import { expressSelector, flattenNested, type Subject, subjectOf } from "./selectors.ts";
import type { SheetOccurrence, Tree } from "./sheets.ts";

// At-rules that are conditions and are carried over around what they hold.
// Inside `@starting-style` an important declaration of a user stylesheet
// wins as it does elsewhere.
const CONDITIONS = new Set(["media", "supports", "container", "starting-style"]);
// At-rules that hold no declaration of a property or token of an element.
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

/** An at-rule that is a condition, as it stands around a rule. */
export interface Wrapper {
  readonly name: string;
  readonly params: string;
}

export interface Sides {
  readonly nova: boolean;
  readonly proton: boolean;
  /** False if it holds under the same conditions whatever the pref says. */
  readonly depends: boolean;
}

/** One declaration of the sheets, with where it stands. */
export interface Declared {
  readonly occurrence: SheetOccurrence;
  /** The at-rules around it that are conditions, outermost first. */
  readonly wrappers: readonly Wrapper[];
  readonly layer: string | undefined;
  /** The selectors of its rule, standing on their own, as one text. */
  readonly selector: string;
  /** The selectors of its rule that a user stylesheet can express. */
  readonly subjects: readonly Subject[];
  /** The selectors of its rule that a user stylesheet cannot express, with the reason. */
  readonly inexpressible: readonly { readonly part: string; readonly reason: string }[];
  /** The property, in lower case, or the token as written. */
  readonly prop: string;
  /** The value; a token's as written, with any comments in it. */
  readonly value: string;
  readonly important: boolean;
  readonly sides: Sides;
  /** An at-rule around it that is not modelled. */
  readonly unmodelled: string | undefined;
}

/** A declaration of Firefox's, as a report names it. */
export interface Described {
  readonly url: string;
  readonly selector: string;
  readonly declaration: string;
}

export const describe = (each: Declared): Described => ({
  url: each.occurrence.url,
  selector: each.selector,
  declaration: `${each.prop}: ${each.value}`,
});

/**
 * Whether something under these conditions holds with Nova, holds with
 * Proton, and whether the pref makes any difference to when it holds.
 */
export function sidesOf(wrappers: readonly Wrapper[]): Sides {
  const conditions = wrappers
    .filter((wrapper) => wrapper.name === "media" && mentionsNova(wrapper.params))
    .map((wrapper) => ({
      on: reduceNovaCondition(wrapper.params, true),
      off: reduceNovaCondition(wrapper.params, false),
    }));
  return {
    nova: conditions.every((each) => each.on !== "never"),
    proton: conditions.every((each) => each.off !== "never"),
    depends: conditions.some((each) => JSON.stringify(each.on) !== JSON.stringify(each.off)),
  };
}

/** The conditions as they read once the pref has the given value; undefined if they cannot hold. */
export function reduceWrappers(
  wrappers: readonly Wrapper[],
  novaEnabled: boolean,
): Wrapper[] | undefined {
  const out: Wrapper[] = [];
  for (const wrapper of wrappers) {
    if (wrapper.name !== "media" || !mentionsNova(wrapper.params)) {
      out.push(wrapper);
      continue;
    }
    const reduced = reduceNovaCondition(wrapper.params, novaEnabled);
    if (reduced === "never") return undefined;
    if (reduced !== "always") out.push({ name: "media", params: reduced.remaining });
  }
  return out;
}

/**
 * Reads every declaration of the sheets that `wanted` says yes to, given the
 * property in lower case or the token, in the order the sheets apply. Also
 * returns Firefox's cascade layers in the order they are first named.
 * Throws on nested or unnamed layers, which are not modelled.
 */
export function readDeclarations(
  occurrences: readonly SheetOccurrence[],
  wanted: (prop: string) => boolean,
): { declared: Declared[]; layers: string[] } {
  const layers: string[] = [];
  const declared: Declared[] = [];
  for (const occurrence of occurrences) {
    const { tree } = occurrence;
    const readNode = (
      node: ChildNode,
      rule: Selectors | undefined,
      wrappers: readonly Wrapper[],
      layer: string | undefined,
      unmodelled: string | undefined,
    ) => {
      if (node.type === "decl") {
        const prop = node.prop.startsWith("--") ? node.prop : node.prop.toLowerCase();
        if (!rule?.raw.length || !wanted(prop)) return;
        declared.push({
          occurrence,
          wrappers,
          layer,
          selector: rule.raw.join(", "),
          subjects: rule.kept.map(subjectOf),
          inexpressible: rule.lost,
          prop,
          // A token's value is its text, comments included, and that text is
          // what the token computes to.
          value: (prop.startsWith("--") ? node.raws.value?.raw : undefined) ?? node.value,
          important: node.important === true,
          sides: sidesOf(wrappers),
          unmodelled,
        });
      } else if (node.type === "rule") {
        const selectors = selectorsOf(node.selector, rule, tree);
        for (const child of node.nodes) readNode(child, selectors, wrappers, layer, unmodelled);
      } else if (node.type === "atrule" && node.nodes && !IGNORED.has(node.name)) {
        let inner = { wrappers, layer, unmodelled };
        if (node.name === "layer") {
          const name = node.params.trim();
          if (layer !== undefined || !/^[\w-]+$/.test(name)) {
            throw new Error(`Nested or unnamed cascade layers are not modelled: @layer ${name}`);
          }
          inner = { ...inner, layer: name };
        } else if (CONDITIONS.has(node.name)) {
          inner = { ...inner, wrappers: [...wrappers, { name: node.name, params: node.params }] };
        } else {
          inner = { ...inner, unmodelled: `@${node.name}` };
        }
        for (const child of node.nodes) {
          readNode(child, rule, inner.wrappers, inner.layer, inner.unmodelled);
        }
      }
    };
    occurrence.root.walkAtRules("layer", (rule) => {
      for (const name of postcss.list.comma(rule.params)) {
        if (!layers.includes(name)) layers.push(name);
      }
    });
    const imported = occurrence.importConditions.map((params) => ({ name: "media", params }));
    for (const node of occurrence.root.nodes) {
      readNode(node, undefined, imported, undefined, undefined);
    }
  }
  return { declared, layers };
}

/** The selectors of a rule, each standing on its own. */
interface Selectors {
  /** As Firefox's sheet says them. */
  readonly raw: readonly string[];
  /** Those of them, as the sheet says them, that can match in the sheet's tree at all. */
  readonly live: readonly string[];
  /** As a user stylesheet can say those of them that it can express. */
  readonly kept: readonly string[];
  /** Those that a user stylesheet cannot express, as the sheet says them, with the reason. */
  readonly lost: readonly { readonly part: string; readonly reason: string }[];
}

/**
 * The selectors of a rule in a sheet of the given tree, inside the rule
 * `outer` if it is nested. A nested selector is relative to its parent's, so
 * what a user stylesheet can express of it is relative to what it can
 * express of the parent: inside a shadow tree's rule for its host, `&[open]`
 * is the host again, and `& .label` is something inside the tree. A selector
 * that cannot match in the tree, such as `:root` in a shadow tree, is
 * neither kept nor lost, and neither is anything nested in it.
 */
function selectorsOf(selector: string, outer: Selectors | undefined, tree: Tree): Selectors {
  const parts = postcss.list.comma(selector);
  const live: string[] = [];
  const kept: string[] = [];
  const lost = new Map<string, { part: string; reason: string }>();
  for (const part of parts) {
    const expressed = expressSelector(part, tree, outer !== undefined);
    const standing = outer ? flattenNested(outer.live, part) : [part];
    if (expressed.selector !== undefined) {
      live.push(...standing);
      kept.push(...(outer ? flattenNested(outer.kept, expressed.selector) : [expressed.selector]));
    }
    for (const { reason } of expressed.unsupported) {
      live.push(...standing);
      for (const each of standing) lost.set(each, { part: each, reason });
    }
    // What is nested in a selector that cannot be expressed cannot be either.
    for (const { part: parent, reason } of outer?.lost ?? []) {
      for (const each of flattenNested([parent], part)) lost.set(each, { part: each, reason });
    }
  }
  return {
    raw: outer ? flattenNested(outer.raw, selector) : parts,
    live: [...new Set(live)],
    kept,
    lost: [...lost.values()],
  };
}

/**
 * `env(hairline)` is one device pixel and exists only in Firefox's own
 * sheets. On a display with one device pixel per CSS pixel Firefox computes
 * it to `1.0px`, which is the text a token has to have there; on denser
 * displays this is too thick.
 */
export function withoutHairline(value: string): string {
  return value.replace(/env\(\s*hairline\s*\)/g, "1.0px");
}

/**
 * The cascade layers in which a part states Firefox's declarations again,
 * named after the part, the kind of tree, and Firefox's own layer.
 *
 * Among a user stylesheet's important declarations Firefox lets a later
 * layer win. Firefox's normal declarations go from its first layer to
 * unlayered rules, a shadow tree's below those of the tree around it; its
 * important declarations take precedence the other way round throughout. If
 * Mozilla changes the first of these, this is the one place to turn round.
 */
export function replayLayers(prefix: string, firefoxLayers: readonly string[]) {
  const kindOf = (tree: Tree) => (tree === "document" ? "document" : "shadow");
  const nameOf = (tree: Tree, original: string | undefined, important = false) =>
    `${prefix}-${important ? "important-" : ""}${kindOf(tree)}-${original ?? "unlayered"}`;
  const normal = [{ hosts: [] }, "document" as const].flatMap((tree) =>
    [...firefoxLayers, undefined].map((original) => ({ tree, original })),
  );
  return {
    nameOf,
    /** From lowest priority to highest. */
    order: [
      ...normal.map(({ tree, original }) => nameOf(tree, original)),
      ...normal.toReversed().map(({ tree, original }) => nameOf(tree, original, true)),
    ],
  };
}

/** The tokens a value refers to, fallbacks included. */
export function tokensIn(value: string): string[] {
  return [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1] as string);
}

/** One declaration to write, with the rule and the conditions it goes under. */
export interface Line {
  readonly wrappers: readonly Wrapper[];
  readonly selector: string;
  readonly declaration: string;
}

/** Writes rules, putting neighbours with the same conditions and selector together. */
export function writeRules(lines: readonly Line[]): string {
  let out = "";
  let open: string[] = [];
  let selector: string | undefined;
  const closeRule = () => {
    if (selector !== undefined) out += "}\n";
    selector = undefined;
  };
  for (const line of lines) {
    const wanted = line.wrappers.map((wrapper) => `@${wrapper.name} ${wrapper.params}`.trim());
    if (wanted.join("\n") !== open.join("\n")) {
      closeRule();
      out += "}\n".repeat(open.length);
      for (const wrapper of wanted) out += `${wrapper} {\n`;
      open = wanted;
    }
    if (line.selector !== selector) {
      closeRule();
      out += `${line.selector} {\n`;
      selector = line.selector;
    }
    out += `  ${line.declaration};\n`;
  }
  closeRule();
  return out + "}\n".repeat(open.length);
}
