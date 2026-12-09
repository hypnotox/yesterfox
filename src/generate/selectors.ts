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
export function isCompound(selector: string): boolean {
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
  // A selector list stands for `:is()` of the list. One selector can be
  // written out where it leads the whole selector; one that names a single
  // element also where it leads a compound, and after other simple selectors
  // unless it starts with a tag name, which has to come first.
  const list = `:is(${parents.join(", ")})`;
  const compound = single !== undefined && isCompound(single) ? single : undefined;
  return parts.map((part) => {
    const at = nestingPositions(part);
    if (at.length === 0) return `${single ?? list} ${part}`;
    let out = "";
    let from = 0;
    for (const position of at) {
      out += part.slice(from, position);
      from = position + 1;
      // `&div` means a `div` that the parent matches. The tag name leads.
      const tag = TAG_NAME.exec(part.slice(from))?.[0];
      if (tag) {
        out += tag + list;
        from += tag.length;
      } else if (position === 0 && single !== undefined) out += single;
      else if (compound === undefined) out += list;
      else if (/[\s>+~(,]/.test(part[position - 1] as string)) out += compound;
      else out += TAG_NAME.test(compound) ? list : compound;
    }
    return out + part.slice(from);
  });
}

/** A tag name at the start of a compound selector, with its namespace prefix if any. */
const TAG_NAME = /^(?:(?:[\w-]+|\*)?\|)?(?:[\w-]+|\*)/;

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

/** What limits the elements that the restore may reach. */
export interface Reach {
  /** The kinds of element, by tag name, whose rules are all among the probed sheets. */
  readonly elementKinds: readonly string[];
  /** Kinds of element whose shadow tree was still empty when the sheets were probed. */
  readonly unprobedHosts: readonly string[];
  /** Selectors for the parts of the window that script builds differently with Nova. */
  readonly builtDifferently: readonly string[];
}

/**
 * What restricts a selector to the elements the restore may reach, to append
 * to its last compound. `revert` and `inherit` undo whatever an element has,
 * read or not, and Proton's rules only fit Proton's elements. So the restore
 * reaches
 * - only kinds of element that were there when the sheets were probed: a
 *   kind that was not may be a custom element with rules in a shadow tree
 *   of its own,
 * - no element inside one whose shadow tree was still empty, which may come
 *   to slot it and have rules for what it slots, and
 * - no element of a part of the window that script builds differently.
 *
 * `kinds` is the first of these and `apart` the other two.
 */
export function reachable(reach: Reach): { readonly kinds: string; readonly apart: string } {
  const { elementKinds, unprobedHosts, builtDifferently } = reach;
  const not: string[] = [];
  if (unprobedHosts.length > 0) not.push(`:is(${unprobedHosts.join(", ")}) > *`);
  if (builtDifferently.length > 0) {
    const parts = `:is(${builtDifferently.join(", ")})`;
    not.push(parts, `${parts} *`);
  }
  return {
    kinds: elementKinds.length > 0 ? `:where(${elementKinds.join(", ")})` : "",
    apart: not.length > 0 ? `:where(:not(${not.join(", ")}))` : "",
  };
}

/**
 * Restricts each selector of a list to the elements the restore may reach.
 * The root element is one of them, and a selector that names a known kind
 * needs no list of kinds; neither does the host of a probed shadow tree,
 * which `ofKnownKind` says the selectors are about.
 */
export function restrictToReachable(selector: string, reach: Reach, ofKnownKind = false): string {
  const { kinds, apart } = reachable(reach);
  return postcss.list
    .comma(selector)
    .map((part) => {
      const subject = subjectOf(part);
      if (subject.root) return part;
      const named =
        ofKnownKind || (subject.type !== undefined && reach.elementKinds.includes(subject.type));
      return subject.base + (named ? "" : kinds) + apart + subject.tail;
    })
    .join(", ");
}

/**
 * Whether the selector names a kind of element, by tag name, that was not
 * there when the sheets were probed, so that a rule for it is out of reach.
 * Nothing is if no kinds were recorded.
 */
export function isOutOfReach(subject: Subject, reach: Pick<Reach, "elementKinds">): boolean {
  const { elementKinds } = reach;
  if (elementKinds.length === 0 || subject.root || subject.type === undefined) return false;
  return !elementKinds.includes(subject.type);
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
  /** Whether the selector says outright that the element is the root element. */
  readonly root: boolean;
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
  const tag = TAG_NAME.exec(outer)?.[0].split("|").pop();
  const type = tag === "*" ? undefined : tag;
  return {
    base,
    tail,
    pseudo: /^::[\w-]+/.exec(tail)?.[0] ?? "",
    id: /#([\w-]+)/.exec(outer)?.[1],
    type,
    root: /:root(?![\w-])/.test(outer),
  };
}

/** Whether the two selectors can be about the same element or pseudo-element. Errs towards yes. */
export function mayCoincide(a: Subject, b: Subject): boolean {
  if (a.pseudo !== b.pseudo) return false;
  if (a.id !== undefined && b.id !== undefined && a.id !== b.id) return false;
  return a.type === undefined || b.type === undefined || a.type === b.type;
}
