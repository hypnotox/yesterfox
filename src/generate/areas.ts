// The areas of the window that a visitor can tick one by one, and the
// selectors that hold an area's part of the restore to its area
// (docs/decisions/selectable-parts.md).

import { AREA_IDS, type AreaId } from "../restore/choices.ts";
import { AREA_PROPERTY } from "../restore/restore.ts";
import type { Tree } from "./sheets.ts";
import { BUILT_DIFFERENTLY } from "./structure.ts";

export type { AreaId } from "../restore/choices.ts";

/** An area and the elements that start it: each with everything inside it, up to another area's root. */
export interface Area {
  readonly id: AreaId;
  /** Selectors for the area's roots; the window's is the root element, which holds every other area. */
  readonly roots: readonly string[];
}

const ROOTS: Readonly<Record<AreaId, readonly string[]>> = {
  // Vertical tabs belong to Tabs, by the owner's choice, although 162
  // builds them inside the sidebar's container (`sidebar-main`).
  tabs: ["#TabsToolbar", "#vertical-tabs"],
  window: [":root"],
  urlbar: ["#urlbar-container", "#search-container"],
  // Not `.sidebar-splitter`, which other splitters share. `#sidebar-container`
  // holds the launcher, `sidebar-main`, which has no id in 162.
  sidebar: [
    "#sidebar-box",
    "#sidebar-container",
    "#sidebar-splitter",
    "#sidebar-launcher-splitter",
  ],
  menus: ["menupopup", "panel", "panelview", "popupnotification", "tooltip", "#mainPopupSet"],
};

/** Every area, in `SELECTABLE`'s order. */
export const AREAS: readonly Area[] = AREA_IDS.map((id) => ({ id, roots: ROOTS[id] }));

/**
 * The custom property that the head of the restore in parts sets on each
 * area's roots to the area's id. Container queries on it hold rules for
 * shadow trees to an area, and captures read it to tell an element's area.
 */
export { AREA_PROPERTY } from "../restore/restore.ts";

/** What holds the rules of one area's part to the area. */
export interface AreaScope {
  readonly id: AreaId;
  /**
   * The document's elements in the area: those whose innermost root is one
   * of the area's, and never one inside a part of the window left to Nova
   * (`BUILT_DIFFERENTLY`). A selector list, to be put inside `:where()`.
   */
  readonly inArea: string;
  /** The container query condition that holds the elements of shadow trees to the area. */
  readonly gate: string;
}

/**
 * The scope of area `id`. Being in the area stops at another area's root
 * inside it, so a root inside another area's part belongs to its own area,
 * with everything inside it. That holds for one level of nesting: an
 * element inside a root of this area, inside another area, inside this area
 * again, is in neither, which the area check shows as rules that did not
 * reach it. No area reaches a part of the window left to Nova, not even
 * one of its own roots there, which `areaRules` does not make a root.
 */
export function areaScope(id: AreaId): AreaScope {
  const foreign = AREAS.filter((each) => each.id !== id && each.id !== "window").flatMap(
    (each) => each.roots,
  );
  const F = `:is(${foreign.join(", ")})`;
  const A = `:is(${BUILT_DIFFERENTLY.join(", ")})`;
  const R = `:is(${ROOTS[id].join(", ")})`;
  // The root element holds everything, so the window's area is everything
  // outside the others.
  const inArea =
    id === "window"
      ? `:is(:root, :root *):not(${F}, ${F} *, ${A}, ${A} *)`
      : `:is(${R}, ${R} *):not(${R} ${F}, ${R} ${F} *, ${A}, ${A} *)`;
  return { id, inArea, gate: `style(${AREA_PROPERTY}: ${id})` };
}

/**
 * The rules that name each element's area, for the head of the restore in
 * parts. Nothing inside a part of the window left to Nova is a root, so it
 * stays in the area of what holds it.
 */
export function areaRules(): string {
  const apart = `:not(:is(${BUILT_DIFFERENTLY.join(", ")}) *)`;
  return AREAS.map(
    (area) =>
      `:is(${area.roots.join(", ")})${area.id === "window" ? "" : apart} {\n  ${AREA_PROPERTY}: ${area.id} !important;\n}\n`,
  ).join("");
}

/** What identifies a rule's subject across the generator and the locate pass: its tree and its base selector. */
export function subjectKey(tree: Tree, base: string): string {
  return `${JSON.stringify(tree)}\n${base}`;
}

/** Where the locate pass found the elements each subject of the property part matches. */
export interface Located {
  /**
   * For each subject the locate pass found, by `subjectKey`, the areas it
   * was found in among the document's elements and among those of shadow
   * trees. A subject found only inside the URL bar's results list is here
   * with both lists empty, so that no part keeps it.
   */
  readonly placed: ReadonlyMap<
    string,
    { readonly document: readonly AreaId[]; readonly shadow: readonly AreaId[] }
  >;
  /** Subjects found in no area, by `subjectKey`. */
  readonly unplaced: ReadonlySet<string>;
  /** Unplaced subjects that can only match inside a part of the window left to Nova. */
  readonly dead: ReadonlySet<string>;
}
