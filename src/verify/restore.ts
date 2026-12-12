// What a restore does to the reference build, which must be nothing (the
// No-op), and what the checks of a restore share: the known differences of
// each scene, the parts left to Nova, and how a problem is told.

import { BOX_NAMES, type Capture } from "../capture/model.ts";
import { inEffect } from "../compare/across.ts";
import {
  type Comparison,
  compareCaptures,
  type Difference,
  isEmpty,
  ownDifferences,
} from "../compare/compare.ts";
import type { Platform } from "../firefox/pins.ts";
import type { Pinned } from "./accepted.ts";
import {
  CLOSE_BUTTON_HEIGHT,
  PAGE_SHADOW,
  type Sentinel,
  TAB_BOX_HEIGHT,
  TAB_RADIUS,
} from "./instrument.ts";

// Known Nova differences that the restore undoes. If one is still there, the
// restore has stopped working, however empty the other checks are. The first
// three come back with the tokens; the shadow around the page is a rule of
// Nova's own, which only the rules for standard properties undo.
export const RESTORED: readonly Sentinel[] = [
  TAB_RADIUS,
  CLOSE_BUTTON_HEIGHT,
  TAB_BOX_HEIGHT,
  PAGE_SHADOW,
];

// Each scene has a known difference of its own that only shows while the
// scene is open, so that a scene which has quietly fallen back to the idle
// window fails instead of passing as one.
export const URLBAR_HEIGHT: Sentinel = {
  what: "height of the URL bar's field above its open results",
  key: "#urlbar/div:1",
  name: "height",
};
export const NOTIFICATION_BORDER: Sentinel = {
  what: "border of a notification bar in split view",
  key: "#tabpanel-1/box:1/vbox:1/notification-message:1",
  name: "border-top-style",
};

export const SIDEBAR_CLOSE_RADIUS: Sentinel = {
  what: "corner radius of the close button in the open sidebar's header",
  key: "#sidebar-panel-header>>/div:1/moz-button:1>>#main-button/span:1",
  name: "border-top-left-radius",
  proton: "8px",
  nova: "24px",
};

/** For each scene, by its name in `SCENES`, the known differences that the restore must put back there. */
export const RESTORED_IN: Readonly<Record<string, readonly Sentinel[]>> = {
  idle: RESTORED,
  urlbarResults: [...RESTORED, URLBAR_HEIGHT],
  // In split view the tabs are inside a wrapper, so the known differences of
  // the tab are elsewhere.
  splitViewNotification: [PAGE_SHADOW, NOTIFICATION_BORDER],
  sidebarOpen: [...RESTORED, SIDEBAR_CLOSE_RADIUS],
};

// Inside a part of the window that is left to Nova, Nova with the restore
// may differ from Nova only in what follows from the Proton-shaped
// surroundings: where the part is and how wide, and what its elements
// inherit from outside, such as the text colour that the restore puts back
// on the root element on Windows and macOS. An element's text colour follows
// the surroundings where the element it inherits from has another text
// colour too, and so on all the way out of the part: Nova works some text
// colours out from the inherited one. A paint that is worked out from such
// an element's text colour, such as the background of the selected result,
// follows as well; it cannot be told from another change of colour, so on
// such an element any one colour may differ. Anything else there is
// Proton's rules applied to Nova's elements.
export const FOLLOWS_SURROUNDINGS: readonly string[] = [
  "box.x",
  "box.y",
  "box.width",
  "width",
  "right",
  "perspective-origin",
  "transform-origin",
];

/** What two captures differ in, behind one problem. */
export interface Evidence extends Comparison {
  readonly problem: string;
  /** The two captures compared: `a` is of the first, `b` of the second. */
  readonly between: readonly [string, string];
}

/** Whether a difference is in a token, a custom property, rather than a standard property or box. */
export const isTokenValue = (difference: Pick<Difference, "name">) =>
  difference.name.startsWith("--");
const COLOUR =
  /^(?:(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|transparent|currentcolor)$/i;
/** Whether a computed value is one colour. */
export const isColour = (value: string) => COLOUR.test(value);

/**
 * A difference between Proton and a capture with the restore that no user
 * sees, let pass in the No-op and in the comparison with the target alike
 * while the element is `display: none` in both captures. It is the owner's
 * exception (2026-12-09, each system's own value since 2026-12-10), not a
 * claim to users, so it is never published; the values are pinned for the
 * systems a row names, so that another change of the property still fails.
 */
export interface Unseen {
  readonly key: string;
  readonly name: string;
  readonly values: Pinned;
  /** The systems whose run measured these values. */
  readonly systems: readonly Platform[];
  /** Exact pinned versions of the target whose restore makes the difference. */
  readonly versions: readonly string[];
  readonly reason: string;
  /** Where it was measured or what causes it: a report artifact, or a file and line. */
  readonly evidence: string;
}

// The hidden box's padding on each system, as 162.0's `--space-small`
// (0.5rem) gives it there.
const SIDEBAR_BOX_REASON =
  "161 sets the hidden box's padding by script only while the box is shown, and the restore's fill states 162.0's `#sidebar-container[hidden] ~ #sidebar-box { padding-inline-start: var(--space-small) }`, which the open box needs; only `display: none` tells the two apart, which a stylesheet's selector cannot see.";
const SIDEBAR_BOX_SOURCE = "chrome://browser/skin/sidebar.css:37-39 in 162.0";
const SIDEBAR_BOX_SEEN =
  "differences- and noop-*.json in every scene and state but the open sidebar's";

export const UNSEEN: readonly Unseen[] = [
  {
    key: "#sidebar-box",
    name: "padding-left",
    values: { proton: "0px", restored: "8px" },
    systems: ["linux"],
    versions: ["162.0", "163.0", "164.0a1"],
    reason: SIDEBAR_BOX_REASON,
    evidence: `${SIDEBAR_BOX_SOURCE}; ${SIDEBAR_BOX_SEEN}, of npm run verify:restore on Linux (2026-12-09) and of the Linux job of Reference run 48428914497 (34f4ad0, 2026-12-10)`,
  },
  {
    key: "#sidebar-box",
    name: "padding-left",
    values: { proton: "0px", restored: "5.5px" },
    systems: ["darwin"],
    versions: ["162.0", "163.0", "164.0a1"],
    reason: SIDEBAR_BOX_REASON,
    evidence: `${SIDEBAR_BOX_SOURCE}; ${SIDEBAR_BOX_SEEN}, of the macOS job of Reference run 48428914497 (34f4ad0, 2026-12-10)`,
  },
  {
    key: "#sidebar-box",
    name: "padding-left",
    values: { proton: "0px", restored: "6px" },
    systems: ["win32"],
    versions: ["162.0", "163.0", "164.0a1"],
    reason: SIDEBAR_BOX_REASON,
    evidence: `${SIDEBAR_BOX_SOURCE}; ${SIDEBAR_BOX_SEEN}, of the Windows jobs of Reference runs 48562425375 (0cf6a64) and 48565477150 (edf00f1), 2026-12-10`,
  },
];

/**
 * The row of `rows` that takes a difference between `proton` (`a`) and
 * `restored` (`b`): one with the difference's key, property and both values,
 * on an element that is `display: none` in both captures; undefined if none
 * does.
 */
export function unseenIn(
  rows: readonly Unseen[],
  proton: Capture,
  restored: Capture,
): (difference: Difference) => Unseen | undefined {
  const [inProton, inRestored] = [reader(proton), reader(restored)];
  return (d) => {
    const row = rows.find(
      (r) =>
        r.key === d.key &&
        r.name === d.name &&
        r.values.proton === d.a &&
        r.values.restored === d.b,
    );
    if (!row) return undefined;
    const hidden = [inProton, inRestored].every((read) => read(d.key, "display") === "none");
    return hidden ? row : undefined;
  };
}

/** The rows of `rows` for `platform` and `version`. */
export const unseenOn = (rows: readonly Unseen[], platform: Platform, version: string) =>
  inEffect(rows, version).filter((row) => row.systems.includes(platform));

/**
 * Every row of `rows` in effect on `platform` for `version` that took
 * nothing in a run: the difference is gone, or shows now, and the row no
 * longer says what is true.
 */
export function staleUnseen(
  rows: readonly Unseen[],
  platform: Platform,
  version: string,
  used: ReadonlySet<Unseen>,
): string[] {
  return unseenOn(rows, platform, version)
    .filter((row) => !used.has(row))
    .map(
      (row) =>
        `The exception for ${row.key} ${row.name}, ${row.values.proton} on Proton and ${row.values.restored} with the restore while hidden, took nothing.`,
    );
}

export interface NoOp {
  /** What the restore changes on Proton outside the parts left to Nova, `unseen` rows included. */
  readonly changed: Comparison;
  readonly problems: readonly string[];
  readonly evidence: readonly Evidence[];
  /** The `unseen` rows that took a difference. */
  readonly usedUnseen: readonly Unseen[];
  /** Tokens that Proton lacks on an element and the restore gives it; reported, never judged. */
  readonly tokensProtonLacks: readonly Difference[];
}

/**
 * The No-op: Proton with the restore (`protonRestored`) must be Proton, in
 * elements, properties, standard values, boxes and tokens alike. No accepted
 * difference applies; only a row of `unseen` takes a difference, on an
 * element hidden in both captures. Differences on the elements of the parts
 * left to Nova (`leftToNova`) are not judged: the restore gives them Nova's
 * tokens, which under Proton's rules no user sees. A token that Proton lacks
 * on an element, such as one new in the target, is reported and not judged,
 * as in the direct check: what it does shows in standard properties (the
 * owner, 2026-12-12). Elements and properties only one capture has are
 * judged everywhere, since a stylesheet adds and removes none of them.
 */
export function assessNoOp(
  proton: Capture,
  protonRestored: Capture,
  leftToNova: ReadonlySet<string>,
  unseen: readonly Unseen[] = [],
): NoOp {
  const { problems, evidence, object } = objections();
  const onProton = compareCaptures(proton, protonRestored);
  const changed = {
    ...onProton,
    differences: onProton.differences.filter((d) => !leftToNova.has(d.key)),
  };
  const lacks = (d: Difference) => isTokenValue(d) && d.a === "";
  const tokensProtonLacks = changed.differences.filter(lacks);
  const takes = unseenIn(unseen, proton, protonRestored);
  const usedUnseen = new Set<Unseen>();
  const notUnseen = changed.differences.filter((d) => {
    if (lacks(d)) return false;
    const row = takes(d);
    if (row) usedUnseen.add(row);
    return row === undefined;
  });
  const objected = { ...changed, differences: notUnseen };
  if (!isEmpty(objected)) {
    object("The restore changes Proton itself", ["Proton", "Proton with the restore"], objected);
  }
  return { changed, problems, evidence, usedUnseen: [...usedUnseen], tokensProtonLacks };
}

/**
 * Of what the restore changes on a design inside the parts of the window
 * left to Nova (`onBase`, from `base` without the restore to `base` with it),
 * the elements' own differences in standard properties and boxes that do not
 * follow from the restored surroundings (see `FOLLOWS_SURROUNDINGS`). What
 * an element inherits from is read from `base`.
 */
export function reachedIntoParts(
  onBase: Comparison,
  base: Capture,
  leftToNova: ReadonlySet<string>,
): Difference[] {
  const otherTextColour = new Set(
    onBase.differences.filter((d) => d.name === "color").map((d) => d.key),
  );
  const inheritsFrom = new Map(
    base.elements.map((element) => [element.key, base.elements[element.parent]?.key]),
  );
  // Whether the element's text colour differs, and that of everything it
  // inherits from up to and including the first element outside the part.
  const recoloured = (key: string) => {
    for (let each: string | undefined = key; each !== undefined; each = inheritsFrom.get(each)) {
      if (!otherTextColour.has(each)) return false;
      if (!leftToNova.has(each)) return true;
    }
    return false;
  };
  const followsColour = (d: Difference) => recoloured(d.key) && isColour(d.a) && isColour(d.b);
  return ownDifferences(onBase, base).filter(
    (d) =>
      leftToNova.has(d.key) &&
      !isTokenValue(d) &&
      !FOLLOWS_SURROUNDINGS.includes(d.name) &&
      !followsColour(d),
  );
}

/** The value a capture has for a key and a property or box name; undefined if it has not that element or property. */
export type Read = (key: string, name: string) => string | undefined;

export function reader(capture: Capture): Read {
  const elements = new Map(capture.elements.map((element) => [element.key, element]));
  const properties = new Map(capture.properties.map((name, index) => [name, index]));
  return (key, name) => {
    const element = elements.get(key);
    if (!element) return undefined;
    const box = (BOX_NAMES as readonly string[]).indexOf(name);
    if (box >= 0) return element.box.length === 0 ? undefined : String(element.box[box]);
    const index = properties.get(name);
    return index === undefined ? undefined : capture.values[element.style[index] as number];
  };
}

export interface Objections {
  readonly problems: string[];
  readonly evidence: Evidence[];
  readonly object: (
    problem: string,
    between: readonly [string, string],
    found: Partial<Comparison>,
  ) => void;
}

/**
 * Collects problems and what lies behind each: `object` records a problem
 * found by comparing two captures, named `between`, with the first few of
 * what they differ in.
 */
export function objections(): Objections {
  const problems: string[] = [];
  const evidence: Evidence[] = [];
  const object = (
    problem: string,
    between: readonly [string, string],
    found: Partial<Comparison>,
  ) => {
    const comparison = { ...NOTHING, ...found };
    problems.push(`${problem}: ${describe(comparison, between)}`);
    evidence.push({ problem, between, ...comparison });
  };
  return { problems, evidence, object };
}

export const NOTHING: Comparison = {
  elementsOnlyInA: [],
  elementsOnlyInB: [],
  propertiesOnlyInA: [],
  propertiesOnlyInB: [],
  differences: [],
};

/** The first three of each kind of thing that two captures differ in. */
export function describe(found: Comparison, [first, second]: readonly [string, string]): string {
  const short = (value: string) => (value.length > 60 ? `${value.slice(0, 60)}…` : value);
  const some = (what: string, all: readonly string[]) =>
    all.length === 0
      ? []
      : [
          `${what}${all.slice(0, 3).join("; ")}${all.length > 3 ? ` and ${all.length - 3} more` : ""}`,
        ];
  return `${[
    ...some(`elements only ${first} has: `, found.elementsOnlyInA),
    ...some(`elements only ${second} has: `, found.elementsOnlyInB),
    ...some(`properties only ${first} has: `, found.propertiesOnlyInA),
    ...some(`properties only ${second} has: `, found.propertiesOnlyInB),
    ...some(
      "",
      found.differences.map((d) => `${d.key} ${d.name}: ${short(d.a)} / ${short(d.b)}`),
    ),
  ].join(". ")}.`;
}
