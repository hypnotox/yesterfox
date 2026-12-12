// What a target build names otherwise than the reference build, although it
// is the same thing: comparisons across the two builds (compareAcrossBuilds)
// leave these out. Each row is checked against the browsers where it can be,
// and a row that no comparison of a run needed is stale.

import type { Known, MayPair, PropertyChange, Used, ValueRename } from "../compare/across.ts";
import { inEffect } from "../compare/across.ts";
import type { Wrapped } from "../compare/wrapped.ts";

export const VALUE_RENAMES: readonly ValueRename[] = [
  {
    name: "position-visibility",
    reference: "anchors-visible",
    target: "anchor-visible",
    versions: ["162.0", "163.0"],
    reason:
      "162.0 spells the keyword `anchor-visible` and reads the old spelling as the new one; it is the initial value, so nearly every element differs by it alone.",
    evidence:
      "renameProbe on Linux, 2026-12-09: 161.0 computes `anchors-visible` as declared and drops `anchor-visible`; 162.0 reads both as `anchor-visible`",
  },
];

export const PROPERTY_CHANGES: readonly PropertyChange[] = [];

export const MAY_PAIR: readonly MayPair[] = [
  {
    key: "#searchmode-switcher-panel-list-urlbar/div:1",
    reference: "div[data-l10n-id=urlbar-searchmode-popup-one-off-header]",
    target: "div[data-l10n-id=urlbar-searchmode-popup-header]",
    versions: ["162.0", "163.0"],
    reason:
      "The header of the search-mode switcher's list has another label under Proton than under Nova; it is the same element in the same place, so it stays judged.",
    evidence:
      "the hints of 161.0 with Nova off and of 162.0 in every scene on Linux, 2026-12-09; 161.0 with Nova on has 162.0's",
  },
];

export const WRAPPED: readonly Wrapped[] = [
  {
    reference: "image",
    target: "box",
    parents: ["toolbarbutton", "toolbarbutton stack"],
    // An image is displayed inline and clips what overflows it, a box is a
    // flex box that does not (Linux, tested 2026-12-12).
    kindProperties: ["display", "overflow-x", "overflow-y", "overflow-clip-margin"],
    versions: ["163.0"],
    reason:
      "163.0's toolbar button wraps its icon, `image.toolbarbutton-icon`, in `box.toolbarbutton-icon` with an `image.toolbarbutton-icon-image` inside; the box keeps the class and the rules for it, so it stands for 161's icon and is judged against it.",
    evidence:
      "chrome://global/content/elements/toolbarbutton.js:49 and :62 in 163.0b3, against :48 and :61 in 161.0; structure-*.json of npm run verify:restore -- --target 163.0 on Linux, 2026-12-12",
  },
];

export const KNOWN: Known = {
  values: VALUE_RENAMES,
  properties: PROPERTY_CHANGES,
  mayPair: MAY_PAIR,
  wrapped: WRAPPED,
};

/** A property declared with a value, to ask a build what it makes of it. */
export interface Declaration {
  readonly name: string;
  readonly value: string;
}

/** What a build makes of a declaration: the value it reads from it, empty if it drops it, and the value it computes. */
export interface Reading {
  readonly declared: string;
  readonly computed: string;
}

/** What to ask each build about the renames: for each, the old spelling and then the new one. */
export function renameDeclarations(renames: readonly ValueRename[]): Declaration[] {
  return renames.flatMap(({ name, reference, target }) => [
    { name, value: reference },
    { name, value: target },
  ]);
}

/**
 * Declares each property with its value on an element of its own in the
 * browser window and reads what the browser makes of it. Runs inside
 * Firefox.
 */
export function renameProbe(declarations: readonly Declaration[]): Reading[] {
  return declarations.map(({ name, value }) => {
    const element = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    document.documentElement.append(element);
    element.style.setProperty(name, value);
    const reading = {
      declared: element.style.getPropertyValue(name),
      computed: getComputedStyle(element).getPropertyValue(name),
    };
    element.remove();
    return reading;
  });
}

/**
 * Returns the renames that the builds do not bear out; nothing if they all
 * hold. `reference` and `target` are what each build made of
 * `renameDeclarations(renames)`. A rename holds where the reference build
 * computes the old spelling as declared, and the target build reads the old
 * spelling as the new one and computes the new one. Reading the declaration,
 * not only the computed value, tells a rename from a keyword the target
 * dropped, whose declaration would leave the initial value.
 */
export function checkRenames(
  renames: readonly ValueRename[],
  reference: readonly Reading[],
  target: readonly Reading[],
): string[] {
  const asked = renameDeclarations(renames).length;
  if (reference.length !== asked || target.length !== asked) {
    return [
      `Asked about ${asked} declarations, the reference build answered ${reference.length} and the target ${target.length}.`,
    ];
  }
  return renames.flatMap((rename, index) => {
    const [oldInReference, oldInTarget, newInTarget] = [
      reference[2 * index],
      target[2 * index],
      target[2 * index + 1],
    ] as [Reading, Reading, Reading];
    const holds =
      oldInReference.computed === rename.reference &&
      oldInTarget.declared === rename.target &&
      oldInTarget.computed === rename.target &&
      newInTarget.computed === rename.target;
    if (holds) return [];
    return [
      `${rename.name}: ${rename.reference} is not ${rename.target} under a new name: the reference build computes ${rename.reference} as ${show(oldInReference.computed)}; the target reads it as ${show(oldInTarget.declared)} and computes ${show(oldInTarget.computed)}, and computes ${rename.target} as ${show(newInTarget.computed)}.`,
    ];
  });
}

/**
 * Returns a problem for every row of `known` for `version` that none of the
 * comparisons of a run left anything out by: the builds no longer differ in
 * it, or the row names something they do not have. Either way it no longer
 * says what is true, and it would hide a difference that came to match it.
 */
export function staleRenames(known: Known, version: string, used: readonly Used[]): string[] {
  const usedRows = new Set<object>(
    used.flatMap((u) => [...u.values, ...u.properties, ...u.mayPair, ...(u.wrapped ?? [])]),
  );
  const unused = (row: object) => !usedRows.has(row);
  return [
    ...inEffect(known.values, version)
      .filter(unused)
      .map(
        (row) => `The rename of ${row.name}: ${row.reference} to ${row.target} left nothing out.`,
      ),
    ...inEffect(known.properties, version)
      .filter(unused)
      .map((row) => `The property change from ${row.reference} to ${row.target} left nothing out.`),
    ...inEffect(known.mayPair, version)
      .filter(unused)
      .map((row) => `The pairing of ${row.key} kept no key paired.`),
    ...inEffect(known.wrapped, version)
      .filter(unused)
      .map(
        (row) =>
          `The ${row.target} that wraps an ${row.reference} under ${row.parents.join(" or ")} keyed no element.`,
      ),
  ];
}

const show = (value: string) => (value === "" ? "nothing" : value);
