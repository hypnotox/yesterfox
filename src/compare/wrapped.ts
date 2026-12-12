// An element that a target build wraps in another, in the place where the
// reference build had it alone: the wrapper takes the element's key and hint
// in the target's captures, so that it is compared with the element it
// stands for, and what it wraps is the target's own, inside it.

import type { Capture } from "../capture/model.ts";
import { type Grounds, inEffect } from "./across.ts";

/** A kind of element that the target wraps in one of another kind. */
export interface Wrapped extends Grounds {
  /** The tag of the reference build's element, which the target puts inside the wrapper. */
  readonly reference: string;
  /** The tag of the wrapper, which stands in the element's place. */
  readonly target: string;
  /**
   * Where the wrapper stands: the tags of its parent and, before it, the
   * parent's parent and so on, such as `toolbarbutton stack`.
   */
  readonly parents: readonly string[];
  /**
   * Properties whose values Firefox gives each kind of element by itself,
   * such as `display`, which differ between the wrapper and the element it
   * stands for whatever the stylesheets say: left out on the wrapper.
   */
  readonly kindProperties: readonly string[];
}

const tagOf = (hint: string) => hint.split("[")[0] ?? hint;

/**
 * The capture of a target with every wrapper that a row of `rows` for its
 * version names keyed and hinted as the element it wraps, and the keys of
 * its siblings and everything inside them numbered as if it were that
 * element. A wrapper is an element of the row's `target` tag, under parents
 * of its `parents`, whose one child is of the `reference` tag, and the first
 * such element of its parent. Marked `wrapper` in the capture. Returns the
 * rows that keyed any element so.
 */
export function rekeyWrapped(
  capture: Capture,
  rows: readonly Wrapped[],
): { capture: Capture; used: Wrapped[] } {
  const inForce = inEffect(rows, capture.firefox.version);
  if (inForce.length === 0) return { capture, used: [] };
  const { elements } = capture;
  const hintOf = (index: number) => {
    const element = elements[index];
    return element ? (capture.values[element.hint] ?? "") : "";
  };
  // An element's children in its own tree, in order, as the capture numbers
  // them: those keyed by an id count too, pseudo-elements and the children
  // of its shadow tree do not.
  const PSEUDO = /::(?:before|after)$/;
  const POSITIONAL = /\/([^/>:]+):\d+$/;
  const children = new Map<number, number[]>();
  for (const [index, element] of elements.entries()) {
    const parent = elements[element.parent];
    if (!parent || PSEUDO.test(element.key) || element.key.startsWith(`${parent.key}>>`)) continue;
    children.set(element.parent, [...(children.get(element.parent) ?? []), index]);
  }
  const positional = (index: number) => {
    const element = elements[index];
    const parent = elements[element?.parent ?? -1];
    return (
      element !== undefined &&
      parent !== undefined &&
      element.key.startsWith(`${parent.key}/`) &&
      POSITIONAL.test(element.key)
    );
  };
  const standsIn = (index: number, chain: string) => {
    let at = elements[index]?.parent ?? -1;
    for (const tag of chain.split(" ").reverse()) {
      if (at < 0 || tagOf(hintOf(at)) !== tag) return false;
      at = elements[at]?.parent ?? -1;
    }
    return true;
  };
  // One wrapper in a parent at most: the first, as an element has one icon,
  // and a later box of the same form is an element of the page's own.
  const wrapperRow = new Map<number, Wrapped>();
  const parentsWrapped = new Set<number>();
  for (const index of elements.keys()) {
    const parent = elements[index]?.parent ?? -1;
    if (parentsWrapped.has(parent) || !positional(index)) continue;
    const inside = children.get(index) ?? [];
    const row = inForce.find(
      (each) =>
        tagOf(hintOf(index)) === each.target &&
        inside.length === 1 &&
        tagOf(hintOf(inside[0] ?? -1)) === each.reference &&
        each.parents.some((chain) => standsIn(index, chain)),
    );
    if (!row) continue;
    wrapperRow.set(index, row);
    parentsWrapped.add(parent);
  }
  if (wrapperRow.size === 0) return { capture, used: [] };

  // The new last step of each element whose siblings include a wrapper,
  // counting every sibling by its tag, the wrapper by the wrapped one's.
  const stepOf = new Map<number, string>();
  for (const siblings of children.values()) {
    if (!siblings.some((index) => wrapperRow.has(index))) continue;
    const seen = new Map<string, number>();
    for (const index of siblings) {
      const tag = wrapperRow.get(index)?.reference ?? tagOf(hintOf(index));
      const count = (seen.get(tag) ?? 0) + 1;
      seen.set(tag, count);
      if (positional(index)) stepOf.set(index, `/${tag}:${count}`);
    }
  }

  const values = [...capture.values];
  const valueIndex = (value: string) => {
    const found = values.indexOf(value);
    if (found >= 0) return found;
    values.push(value);
    return values.length - 1;
  };
  const keys: string[] = [];
  const rekeyed = elements.map((element, index) => {
    const parent = elements[element.parent];
    let key = element.key;
    const step = stepOf.get(index);
    if (step) key = key.replace(/\/[^/>:]+:\d+$/, step);
    const under = parent !== undefined && /^(?:\/|>>|::)/.test(key.slice(parent.key.length));
    if (parent && key.startsWith(parent.key) && under && !step) {
      key = (keys[element.parent] ?? parent.key) + key.slice(parent.key.length);
    } else if (parent && step) {
      key = (keys[element.parent] ?? parent.key) + step;
    }
    keys.push(key);
    const row = wrapperRow.get(index);
    // The wrapped element holds what told the reference build's element
    // apart, such as its `src`, so the wrapper takes its hint.
    const hint = row ? valueIndex(hintOf(children.get(index)?.[0] ?? -1)) : element.hint;
    return row ? { ...element, key, hint, wrapper: true as const } : { ...element, key, hint };
  });
  return {
    capture: { ...capture, values, elements: rekeyed },
    used: [...new Set(wrapperRow.values())],
  };
}
