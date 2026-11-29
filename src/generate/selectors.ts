// What a selector from one of Firefox's stylesheets has to become in
// userChrome.css to mean the same thing. A user stylesheet applies in every
// tree at once, and cannot name a shadow tree's host from the inside.

import postcss from "postcss";
import type { Tree } from "./sheets.ts";

/** Why a rule for something inside a shadow tree cannot be carried over. */
export const EVERY_TREE = "would apply inside every tree, not only this one";

export interface Expressed {
  /** The selector to use, or undefined if no part of the original can match or be expressed. */
  readonly selector: string | undefined;
  /** Parts that would match in the sheet's own tree but cannot be expressed, with the reason. */
  readonly unsupported: readonly { readonly part: string; readonly reason: string }[];
}

/**
 * Rewrites the selector of a rule for the tree its sheet applies in.
 * `nested` is true for a rule inside another rule, whose selector is relative
 * to its parent's.
 */
export function expressSelector(selector: string, tree: Tree, nested: boolean): Expressed {
  const kept: string[] = [];
  const unsupported: { part: string; reason: string }[] = [];
  for (const part of postcss.list.comma(selector)) {
    if (part.includes("::part(")) {
      unsupported.push({ part, reason: "::part() does not match from a user stylesheet" });
    } else if (tree === "document") {
      // Nothing in a document sheet is a shadow host seen from the inside, so a
      // part that requires one is dead. Inside :is() or :not() it is only one
      // alternative, and the part stays as written.
      if (!requiresHost(part)) kept.push(part);
    } else if (nested) {
      if (part.startsWith("&") && isCompound(part)) kept.push(part);
      else unsupported.push({ part, reason: EVERY_TREE });
    } else if (/^(\*\|)?\*?:root\b/.test(part)) {
      // A shadow tree has no root element.
    } else {
      const host = /^:host(?:\((.*)\))?(.*)$/s.exec(part);
      if (host && isCompound(part) && !part.includes(":host-context")) {
        const [, argument, rest] = host;
        const names = `:is(${tree.hosts.join(", ")})`;
        kept.push(`${names}${argument ? `:is(${argument})` : ""}${rest ?? ""}`);
      } else {
        unsupported.push({ part, reason: EVERY_TREE });
      }
    }
  }
  return { selector: kept.length > 0 ? kept.join(", ") : undefined, unsupported };
}

/** Whether a selector names one element, with no combinator leading to another. */
function isCompound(selector: string): boolean {
  let depth = 0;
  for (const char of selector) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(char)) return false;
  }
  return true;
}

/** Whether a selector can only match where `:host` matches. */
function requiresHost(selector: string): boolean {
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (depth === 0 && /^:host(?![\w-])/.test(selector.slice(i))) return true;
  }
  return false;
}

/**
 * Writes the selector of a rule nested in another rule as one that stands on
 * its own. `parents` are the parent rule's selectors, already standing on
 * their own; undefined for a rule that is not nested. Returns nothing for a
 * rule that cannot match: a nested rule refers to its parent's elements,
 * never to a pseudo-element, so inside `a::before` nothing matches.
 */
export function flattenNested(outer: readonly string[] | undefined, selector: string): string[] {
  const parts = postcss.list.comma(selector);
  if (!outer) return parts;
  const parents = outer.filter((parent) => subjectOf(parent).tail === "");
  if (parents.length === 0) return [];
  const [only] = parents;
  const single = parents.length === 1 && only !== undefined ? only : undefined;
  const whole = single ?? `:is(${parents.join(", ")})`;
  // A selector list stands for `:is()` of the list. One selector can be
  // written out where it leads, and anywhere if it names a single element.
  const enclosed =
    single !== undefined && isCompound(single) ? single : `:is(${parents.join(", ")})`;
  return parts.map((part) => {
    const at = nestingPositions(part);
    if (at.length === 0) return `${whole} ${part}`;
    let out = "";
    let from = 0;
    for (const position of at) {
      const typeFollows = /^[\w*|-]/.test(part.slice(position + 1));
      out += part.slice(from, position) + (position === 0 && !typeFollows ? whole : enclosed);
      from = position + 1;
    }
    return out + part.slice(from);
  });
}

/** Where a selector refers to its parent rule with `&`. */
function nestingPositions(selector: string): number[] {
  const positions: number[] = [];
  let quote = "";
  let brackets = 0;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "[") brackets++;
    else if (char === "]") brackets--;
    else if (char === "&" && brackets === 0) positions.push(i);
  }
  return positions;
}

/** The element a selector is about, as far as it can be read off the selector. */
export interface Subject {
  /** The selector up to its pseudo-element. */
  readonly base: string;
  /** The pseudo-element and what follows it; empty if the selector names an element. */
  readonly tail: string;
  /** The name of the pseudo-element, such as `::before`; empty if there is none. */
  readonly pseudo: string;
  /** The id that the element must have, if the selector says so outright. */
  readonly id: string | undefined;
  /** The tag name that the element must have, if the selector says so outright. */
  readonly type: string | undefined;
}

/** Reads what one selector, without commas, says about the element it matches. */
export function subjectOf(selector: string): Subject {
  let depth = 0;
  let compoundAt = 0;
  let tailAt = -1;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i] as string;
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(char)) {
      compoundAt = i + 1;
      tailAt = -1;
    } else if (depth === 0 && tailAt < 0 && selector.startsWith("::", i)) tailAt = i;
  }
  const base = tailAt < 0 ? selector : selector.slice(0, tailAt);
  const tail = tailAt < 0 ? "" : selector.slice(tailAt);
  const compound = base.slice(compoundAt);
  // Only what stands outside any parentheses is required of the element.
  let outer = "";
  depth = 0;
  for (const char of compound) {
    if (char === "(" || char === "[") depth++;
    if (depth === 0) outer += char;
    if (char === ")" || char === "]") depth--;
  }
  const type = /^(?:[\w*-]*\|)?([\w-]+)/.exec(outer)?.[1];
  return {
    base,
    tail,
    pseudo: /^::[\w-]+/.exec(tail)?.[0] ?? "",
    id: /#([\w-]+)/.exec(outer)?.[1],
    type,
  };
}

/** Whether the two selectors can be about the same element or pseudo-element. Errs towards yes. */
export function mayCoincide(a: Subject, b: Subject): boolean {
  if (a.pseudo !== b.pseudo) return false;
  if (a.id !== undefined && b.id !== undefined && a.id !== b.id) return false;
  return a.type === undefined || b.type === undefined || a.type === b.type;
}
