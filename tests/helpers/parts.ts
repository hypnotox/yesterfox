import type { Capture } from "../../src/capture/model.ts";
import { AREA_PROPERTY, type AreaId } from "../../src/generate/areas.ts";
import { AREA_IDS } from "../../src/restore/choices.ts";
import type { StateEvidence } from "../../src/verify/parts.ts";
import { type CaptureSpec, type ElementSpec, makeCapture } from "./capture.ts";

// A small window with an element or two in each area, as the target shows
// it without a restore, with the whole restore, and with a combination of
// the base and some areas, each built the way the restore in parts works:
//
// - the base sets the tokens (`--tab-bg`) and Proton's colours and corners
//   (`background-color`, `border-radius`) everywhere;
// - each area's part sets Proton's `padding-top` on its own elements, where
//   the base alone leaves a value between Nova's and Proton's;
// - the tabs' part sets `color` on the tab strip, which every element below
//   inherits, a menu of a tab included, and the menus' part sets it on that
//   menu as well.

/** Each element's area and the element it inherits from. An area of "" is in none, as a closed menu. */
export const ELEMENTS: Readonly<Record<string, { area: AreaId | ""; parent?: string }>> = {
  "#main-window": { area: "window" },
  "#nav-bar": { area: "window", parent: "#main-window" },
  "#TabsToolbar": { area: "tabs", parent: "#main-window" },
  "#tab": { area: "tabs", parent: "#TabsToolbar" },
  "#tab-menu": { area: "menus", parent: "#tab" },
  "#tab-menu-item": { area: "menus", parent: "#tab-menu" },
  "#urlbar-container": { area: "urlbar", parent: "#nav-bar" },
  "#sidebar-box": { area: "sidebar", parent: "#main-window" },
  "#closed-menu": { area: "", parent: "#main-window" },
};

export const PROPERTIES = [
  "background-color",
  "border-radius",
  "color",
  "padding-top",
  "width",
  "--tab-bg",
  AREA_PROPERTY,
];
const INHERITED = ["color", "--tab-bg", AREA_PROPERTY];

/** What the window shows: the target alone, with the whole restore, or with the base and the areas ticked. */
export type Design = "target" | "whole" | { readonly ticked: readonly AreaId[] };

/**
 * The window in `design`, with `changes` made to the style of some elements
 * and `extra` elements added. The head of the parts names each element's
 * area, so only a combination reports one.
 */
export function partsWindow(
  design: Design,
  changes: Readonly<Record<string, Record<string, string>>> = {},
  extra: Readonly<Record<string, { area: AreaId; parent: string }>> = {},
  spec: CaptureSpec = {},
): Capture {
  const all = { ...ELEMENTS, ...extra };
  const ticked = design === "whole" ? AREA_IDS : design === "target" ? [] : design.ticked;
  const proton = design !== "target";
  const colourOf = (key: string): string => {
    if (key === "#TabsToolbar" && ticked.includes("tabs")) return "red";
    if (key === "#tab-menu" && ticked.includes("menus")) return "red";
    const parent = all[key]?.parent;
    return parent ? colourOf(parent) : "black";
  };
  const elements: Record<string, ElementSpec> = {};
  for (const [key, { area, parent }] of Object.entries(all)) {
    const style =
      area === ""
        ? Object.fromEntries(PROPERTIES.map((name) => [name, ""]))
        : {
            "background-color": proton ? "grey" : "white",
            "border-radius": proton ? "4px" : "0px",
            color: colourOf(key),
            "padding-top": ticked.includes(area) ? "4px" : proton ? "3px" : "2px",
            width: "100px",
            "--tab-bg": proton ? "proton" : "nova",
            [AREA_PROPERTY]: typeof design === "object" ? area : "",
          };
    elements[key] = {
      ...(parent ? { parent } : {}),
      style: { ...style, ...changes[key] },
    };
  }
  return makeCapture(elements, { properties: PROPERTIES, inherited: INHERITED, ...spec });
}

/** The captures one state judges combinations by, built as `partsWindow` builds them. */
export function partsState(): StateEvidence {
  return {
    target: partsWindow("target"),
    whole: partsWindow("whole"),
    colours: partsWindow({ ticked: [] }),
    joined: partsWindow({ ticked: AREA_IDS }),
  };
}
