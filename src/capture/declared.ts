// What Nova's own rules set on each element of a capture, read from what the
// capture recorded as declared.

import { sidesOf } from "../generate/declarations.ts";
import type { Capture } from "./model.ts";

/**
 * For each element, by key, the standard properties that a rule holding
 * otherwise with Nova than without, and holding with Nova, sets on it: a rule
 * under a `-moz-pref("browser.nova.enabled")` condition, as the generator
 * reads such conditions. Logical properties are given as the physical ones
 * that a capture compares (`physicalName`). Elements without any are left
 * out. Meant for a capture with Nova on, where some always apply. Throws if
 * the capture did not record what was declared, or if no element has any:
 * then the reading of the rules or their conditions saw none of Nova's, and a
 * check on the result would pass on seeing nothing.
 */
export function novaDeclared(capture: Capture): Map<string, Set<string>> {
  const { declared } = capture;
  if (!declared) throw new Error("The capture did not record what was declared on its elements.");
  const novaOn = declared.conditions.map((chain) => {
    const sides = sidesOf(chain);
    return sides.depends && sides.nova;
  });
  const byKey = new Map<string, Set<string>>();
  for (const [index, element] of capture.elements.entries()) {
    const names = new Set<string>();
    for (const [chain, indices] of declared.elements[index] ?? []) {
      if (!novaOn[chain]) continue;
      for (const name of indices) names.add(physicalName(declared.names[name] as string));
    }
    if (names.size > 0) byKey.set(element.key, names);
  }
  if (byKey.size === 0) {
    throw new Error(
      `No rule under the Nova pref sets anything on the capture's elements (${declared.conditions.length} conditions recorded): Nova's rules were not seen.`,
    );
  }
  return byKey;
}

// The pinned builds are en-US, so every element is horizontal and left to right.
const SIDES: Readonly<Record<string, string>> = {
  "inline-start": "left",
  "inline-end": "right",
  "block-start": "top",
  "block-end": "bottom",
};
const CORNERS: Readonly<Record<string, string>> = {
  "start-start": "top-left",
  "start-end": "top-right",
  "end-start": "bottom-left",
  "end-end": "bottom-right",
};
const SIZES: Readonly<Record<string, string>> = { inline: "width", block: "height" };
const AXES: Readonly<Record<string, string>> = { inline: "x", block: "y" };

/**
 * The physical property that a logical one sets in a horizontal, left-to-right
 * element, as in `padding-inline-start` to `padding-left`; any other name as
 * it is.
 */
export function physicalName(name: string): string {
  return name
    .replace(/^border-(start-start|start-end|end-start|end-end)-radius$/, (_, corner: string) => {
      return `border-${CORNERS[corner]}-radius`;
    })
    .replace(/^inset-((?:inline|block)-(?:start|end))$/, (_, side: string) => SIDES[side] as string)
    .replace(/-((?:inline|block)-(?:start|end))(?=-|$)/, (_, side: string) => `-${SIDES[side]}`)
    .replace(/(^|-)(inline|block)-size$/, (_, dash: string, axis: string) => dash + SIZES[axis])
    .replace(
      /^(overflow|overscroll-behavior)-(inline|block)$/,
      (_, property: string, axis: string) => {
        return `${property}-${AXES[axis]}`;
      },
    );
}
