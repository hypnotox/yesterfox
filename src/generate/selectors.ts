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
