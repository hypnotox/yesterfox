// The differences the checks accept: what the restore knowingly leaves, on
// which systems, builds, and scenes, and why. This is the list published as
// what the restore cannot bring back, so every entry is a claim to users.

import type { Difference } from "../compare/compare.ts";
import { type Platform, REFERENCE_BUILD } from "../firefox/pins.ts";

/** What every entry says: where it holds, and the claim to users. */
interface Claim {
  readonly systems: readonly Platform[];
  /** Exact pinned versions of a target, such as `162.0`. */
  readonly versions: readonly string[];
  /** Names of scenes in `SCENES`; every scene if left out. */
  readonly scenes?: readonly string[];
  /** One sentence for users: what they see. */
  readonly what: string;
  /** Why the restore cannot do better. */
  readonly reason: string;
  /** Where it was measured or what causes it: a report artifact, or a file and line. */
  readonly evidence: string;
}

/** Proton's value and the target's with the restore, which a difference holds as `a` and `b`. */
export interface Pinned {
  readonly proton: string;
  readonly restored: string;
}

/** The target with the restore keeps other values than Proton on the element's properties, and the restore cannot put them back. */
export interface NotRestored extends Claim {
  readonly kind: "notRestored";
  /** The element's key, as in a capture. */
  readonly key: string;
  /** The properties or box names accepted on the element. */
  readonly names: readonly string[];
  /**
   * The only values accepted on the one property in `names`, so that another
   * change of it still fails. Required for box names, with one system: where
   * an element sits differs from system to system.
   */
  readonly values?: Pinned;
}

/** Elements Proton has and the target has not, each root with everything inside it. */
export interface Gone extends Claim {
  readonly kind: "gone";
  readonly keys: readonly string[];
}

/** Elements the target has and Proton has not, each root with everything inside it. */
export interface Added extends Claim {
  readonly kind: "added";
  readonly keys: readonly string[];
  /**
   * The properties the restore may change inside the roots, the target
   * against the target with the restore; it may change no other. Never
   * geometry, which is accepted only with pinned values.
   */
  readonly restores?: readonly string[];
}

export type Accepted = NotRestored | Gone | Added;
export type AcceptedKind = Accepted["kind"];

/** What a check found: a difference, or for `gone` and `added` an element's key alone. */
export interface Found {
  readonly key: string;
  readonly name?: string;
  readonly a?: string;
  readonly b?: string;
}

/** Where a difference was found. */
export interface Where {
  readonly platform: Platform;
  readonly version: string;
  readonly scene: string;
}

/** One build's whole run of the check. */
export interface Run {
  readonly platform: Platform;
  readonly version: string;
  readonly scenes: readonly string[];
  /** The kinds the run asked `accepting` about; an entry of another kind could not have matched. */
  readonly kinds: readonly AcceptedKind[];
}

/** How an entry fared in a run. */
export interface Use {
  readonly entry: Accepted;
  /** Whether the run could have matched the entry. */
  readonly inRange: boolean;
  /** The entry's slots that matched at least once: properties, roots, and `restores <property>`. */
  readonly used: readonly string[];
  /** Those that were in range and matched nothing. */
  readonly stale: readonly string[];
}

// What 162.0's restore leaves on Linux, from the reports of
// `npm run verify:restore` on 2026-12-09 (out/restore/target-162.0/). The
// Windows and macOS entries come only from those systems' Reference runs.
const RUN_162_LINUX = "out/restore/target-162.0/ of npm run verify:restore on Linux, 2026-12-09";
const SPLIT_VIEW = ["splitViewNotification"];
const NOTIFICATION = "#tabpanel-1/box:1/vbox:1/notification-message:1";
const NOTIFICATION_ICON = `${NOTIFICATION}>>/div:1/div:1`;
const NOTIFICATION_ICON_WHAT =
  "The icon of a notification bar sits at the top of the bar instead of beside its text.";
const NOTIFICATION_ICON_REASON =
  "162.0 places the box around the icon with a rule for the inside of the bar's shadow tree (`.icon-container` under `:host(.infobar)`, in its Nova block), and a user stylesheet cannot say 'inside this kind of element only'.";
const NOTIFICATION_ICON_SOURCE = `chrome://global/content/elements/infobar.css:78-100 in 162.0; differences-splitViewNotification-*.json, ${RUN_162_LINUX}`;
const NOTIFICATION_BUTTON_WHAT =
  "The buttons of a notification bar are Firefox 162.0's new buttons, smaller than Proton's.";
const NOTIFICATION_BUTTON_REASON =
  "162.0 builds the bar's buttons as `moz-button`, whose inside is a shadow tree of its own, in place of Proton's `button`; the restore takes Nova's look off the new button, but cannot make it Proton's, so the box that holds it is 26 px high where Proton's is 38 px, and sits 6 px lower.";
const NOTIFICATION_BUTTON_SPANS = [
  `${NOTIFICATION}/span:1`,
  `${NOTIFICATION}>>/div:1/div:2/span:1`,
];

/** A `notRestored` entry on Linux in split view, for 162.0, with its values pinned. */
const pinnedInSplitView = (
  key: string,
  name: string,
  proton: string,
  restored: string,
  what: string,
  reason: string,
  evidence: string,
): Accepted => ({
  kind: "notRestored",
  key,
  names: [name],
  values: { proton, restored },
  systems: ["linux"],
  versions: ["162.0"],
  scenes: SPLIT_VIEW,
  what,
  reason,
  evidence,
});

export const ACCEPTED: readonly Accepted[] = [
  // The notification bar's icon, by the rule inside its shadow tree; its
  // box sits higher in the default and dark states than in compact.
  pinnedInSplitView(
    NOTIFICATION_ICON,
    "align-self",
    "auto",
    "flex-start",
    NOTIFICATION_ICON_WHAT,
    NOTIFICATION_ICON_REASON,
    NOTIFICATION_ICON_SOURCE,
  ),
  ...[NOTIFICATION_ICON, `${NOTIFICATION_ICON}/img:1`].flatMap((key) =>
    [
      ["116", "99"],
      ["103", "86"],
    ].map(([proton = "", restored = ""]) =>
      pinnedInSplitView(
        key,
        "box.y",
        proton,
        restored,
        NOTIFICATION_ICON_WHAT,
        NOTIFICATION_ICON_REASON,
        `${NOTIFICATION_ICON_SOURCE}: ${proton} px on Proton and ${restored} px with the restore in the ${proton === "103" ? "compact state" : "default and dark states"}`,
      ),
    ),
  ),
  // The notification bar's button, rebuilt: Proton's is gone, 162.0's is
  // added, and the text beside it follows its height.
  {
    kind: "gone",
    keys: [`${NOTIFICATION}/span:1/button:1`],
    systems: ["linux"],
    versions: ["162.0"],
    scenes: SPLIT_VIEW,
    what: NOTIFICATION_BUTTON_WHAT,
    reason: NOTIFICATION_BUTTON_REASON,
    evidence: `structure-splitViewNotification-*.json, ${RUN_162_LINUX}`,
  },
  {
    kind: "added",
    keys: [`${NOTIFICATION}/span:1/moz-button:1`],
    // What the restore changes on the new button: it undoes Nova's rules for
    // `moz-button`, which round it into a pill with a border and no fill.
    restores: [
      "width",
      "background-color",
      "border-top-color",
      "border-right-color",
      "border-bottom-color",
      "border-left-color",
      "border-top-left-radius",
      "border-top-right-radius",
      "border-bottom-right-radius",
      "border-bottom-left-radius",
      "padding-left",
      "padding-right",
    ],
    systems: ["linux"],
    versions: ["162.0"],
    scenes: SPLIT_VIEW,
    what: NOTIFICATION_BUTTON_WHAT,
    reason: NOTIFICATION_BUTTON_REASON,
    evidence: `structure-splitViewNotification-*.json (restoredOnAdded: radius 24 px to 8 px, padding 12 px to 16 px, a fill instead of a border), ${RUN_162_LINUX}`,
  },
  ...NOTIFICATION_BUTTON_SPANS.flatMap((key) => [
    pinnedInSplitView(
      key,
      "height",
      "38px",
      "26px",
      NOTIFICATION_BUTTON_WHAT,
      NOTIFICATION_BUTTON_REASON,
      `differences-splitViewNotification-*.json, ${RUN_162_LINUX}`,
    ),
    pinnedInSplitView(
      key,
      "box.height",
      "38",
      "26",
      NOTIFICATION_BUTTON_WHAT,
      NOTIFICATION_BUTTON_REASON,
      `differences-splitViewNotification-*.json, ${RUN_162_LINUX}`,
    ),
    ...[
      ["105", "111"],
      ["92", "98"],
    ].map(([proton = "", restored = ""]) =>
      pinnedInSplitView(
        key,
        "box.y",
        proton,
        restored,
        NOTIFICATION_BUTTON_WHAT,
        NOTIFICATION_BUTTON_REASON,
        `differences-splitViewNotification-*.json: ${proton} px on Proton and ${restored} px with the restore in the ${proton === "92" ? "compact state" : "default and dark states"}, ${RUN_162_LINUX}`,
      ),
    ),
  ]),
  // The footer of each page in split view, renamed and rebuilt.
  {
    kind: "gone",
    keys: [
      "#tabpanel-1/box:1/stack:1/split-view-footer:1",
      "#tabpanel-2/box:1/stack:1/split-view-footer:1",
    ],
    systems: ["linux"],
    versions: ["162.0"],
    scenes: SPLIT_VIEW,
    what: "In split view, the bar with a page's address at the foot of the page is Firefox 162.0's new one.",
    reason:
      "162.0 replaces Proton's `split-view-footer` with an `address-footer` element; the restore styles the new one but cannot bring back the old.",
    evidence: `structure-splitViewNotification-*.json, ${RUN_162_LINUX}`,
  },
  {
    kind: "added",
    keys: [
      "#tabpanel-1/box:1/stack:1/address-footer:1",
      "#tabpanel-2/box:1/stack:1/address-footer:1",
    ],
    // Its corners, the colour of its warning icon, and where it sits, as
    // the restore states them over Nova's.
    restores: [
      "border-top-left-radius",
      "border-bottom-right-radius",
      "stroke",
      "top",
      "bottom",
      "left",
      "right",
    ],
    systems: ["linux"],
    versions: ["162.0"],
    scenes: SPLIT_VIEW,
    what: "In split view, the bar with a page's address at the foot of the page is Firefox 162.0's new one.",
    reason:
      "162.0 replaces Proton's `split-view-footer` with an `address-footer` element; the restore styles the new one but cannot bring back the old.",
    evidence: `structure-splitViewNotification-*.json (restoredOnAdded: corners 12 px to 8 px, the warning icon's colour, and a 1 px shift, which shows in top only in the compact state), ${RUN_162_LINUX}`,
  },
  // Closed panels whose elements 162.0 built anew.
  {
    kind: "gone",
    keys: [
      "#tab-group-properties-and-actions/div:1",
      ...["blue", "purple", "cyan", "orange", "yellow", "pink", "green", "gray", "red"].map(
        (colour) => `#tab-group-editor-swatch-${colour}`,
      ),
    ],
    systems: ["linux"],
    versions: ["162.0"],
    what: "The colour swatches of the tab group editor are Firefox 162.0's new ones.",
    reason:
      "162.0 builds the swatches anew, as a `moz-visual-picker`, only when the editor first opens, in place of Proton's radio buttons and their labels; a stylesheet cannot bring the old elements back.",
    evidence: `structure-*.json in every scene and state, ${RUN_162_LINUX}; chrome://browser/content/tabbrowser/tabgroup-menu.mjs:752-797 in 162.0`,
  },
  {
    kind: "added",
    keys: ["#tab-group-editor-swatches-placeholder"],
    systems: ["linux"],
    versions: ["162.0"],
    what: "The colour swatches of the tab group editor are Firefox 162.0's new ones.",
    reason:
      "162.0 builds the swatches anew, as a `moz-visual-picker`, only when the editor first opens, in place of Proton's radio buttons and their labels; a stylesheet cannot bring the old elements back.",
    evidence: `structure-*.json in every scene and state, ${RUN_162_LINUX}; chrome://browser/content/tabbrowser/tabgroup-menu.mjs:752-797 in 162.0`,
  },
  {
    kind: "gone",
    keys: [
      "#downloadsPanel-blockedSubview-unblockButton/hbox:1",
      "#downloadsPanel-blockedSubview-deleteButton/hbox:1",
      "#downloadsPanel-privateBrowsing/moz-button-group:1/button:1",
      "#downloadsPanel-privateBrowsing/moz-button-group:1/button:2",
    ],
    systems: ["linux"],
    versions: ["162.0"],
    what: "In the downloads panel, the buttons for a blocked download and for private downloads are Firefox 162.0's new buttons.",
    reason:
      "162.0 builds these buttons as `moz-button`, whose inside is a shadow tree of its own, in place of Proton's `button`; a stylesheet cannot bring the old elements back.",
    evidence: `structure-*.json in every scene and state, ${RUN_162_LINUX}; chrome://browser/content/browser.xhtml:3893-3924 in 162.0`,
  },
  {
    kind: "added",
    keys: [
      "#downloadsPanel-blockedSubview-unblockButton>>#main-button",
      "#downloadsPanel-blockedSubview-deleteButton>>#main-button",
      "#downloadsPanel-privateBrowsing-deleteButton",
      "#downloadsPanel-privateBrowsing-acceptButton",
    ],
    systems: ["linux"],
    versions: ["162.0"],
    what: "In the downloads panel, the buttons for a blocked download and for private downloads are Firefox 162.0's new buttons.",
    reason:
      "162.0 builds these buttons as `moz-button`, whose inside is a shadow tree of its own, in place of Proton's `button`; a stylesheet cannot bring the old elements back.",
    evidence: `structure-*.json in every scene and state, ${RUN_162_LINUX}; chrome://browser/content/browser.xhtml:3893-3924 in 162.0`,
  },
  {
    kind: "added",
    keys: [
      "#menu_widgetsSidebar",
      "#sidebar-history-context-delete-card",
      "#sidebar-history-context-forget-card-site",
    ],
    systems: ["linux"],
    versions: ["162.0"],
    what: "Menu items that Firefox 162.0 adds are there: one in the View menu's list of sidebars, and two in the context menu of the history sidebar.",
    reason:
      "They are new features of 162.0, not part of the look; a restore of the look leaves them, and the restore does not change them.",
    evidence: `structure-*.json in every scene and state, ${RUN_162_LINUX}; chrome://browser/content/browser.xhtml:1111-1114 and chrome://browser/content/sidebar/browser-sidebar.js:285 in 162.0`,
  },
  // A file 162.0 redrew without a switch between the designs, which the
  // restore leaves (rule (vi) of the icons).
  {
    kind: "notRestored",
    key: "chrome://global/skin/icons/pdf.svg",
    names: ["drawing"],
    systems: ["linux"],
    versions: ["162.0"],
    what: "The icon of a PDF file is Firefox 162.0's new drawing.",
    reason:
      "162.0 redrew the file in place, with no drawing of Proton's left in it to show, and the restore draws icons only from what their files hold.",
    evidence: `icons-target.json (drift), ${RUN_162_LINUX}; chrome://global/skin/icons/pdf.svg in 161.0 and 162.0`,
  },
];

export function applies(entry: Accepted, where: Where): boolean {
  return (
    entry.systems.includes(where.platform) &&
    entry.versions.includes(where.version) &&
    (entry.scenes === undefined || entry.scenes.includes(where.scene))
  );
}

/** Whether `key` is `root` or inside it, through a child `/`, a shadow tree `>>`, or a pseudo-element `::`. */
export function isWithin(key: string, root: string): boolean {
  if (!key.startsWith(root)) return false;
  const rest = key.slice(root.length);
  return rest === "" || rest.startsWith("/") || rest.startsWith(">>") || rest.startsWith("::");
}

const INSIDE = "inside ";
const RESTORES = "restores ";

/**
 * The slot of an entry that takes what was found: the property for an entry
 * on one element, which must hold the pinned values if any. For `gone` and
 * `added`, the root when the root itself was found, and `inside <root>` for
 * an element inside it: that takes the element too, but does not count as
 * using the root, so a root that is not itself gone or added is stale.
 */
function slotOf(entry: Accepted, found: Found): string | undefined {
  if (entry.kind === "gone" || entry.kind === "added") {
    const root = entry.keys.find((key) => isWithin(found.key, key));
    if (root === undefined) return undefined;
    return found.key === root ? root : INSIDE + root;
  }
  if (entry.key !== found.key || found.name === undefined) return undefined;
  if (!entry.names.includes(found.name)) return undefined;
  const pin = entry.values;
  if (pin && (found.a !== pin.proton || found.b !== pin.restored)) return undefined;
  return found.name;
}

/** Whether the entry is about what was found: see `accepting`. */
export function matches(entry: Accepted, found: Found): boolean {
  return slotOf(entry, found) !== undefined;
}

const slotsOf = (entry: Accepted): readonly string[] => {
  if (entry.kind === "gone") return entry.keys;
  if (entry.kind === "added") {
    return [...entry.keys, ...(entry.restores ?? []).map((name) => RESTORES + name)];
  }
  return entry.names;
};
const useOf = (index: number, slot: string) => `${index}:${slot}`;

/**
 * Accepts what was found at `where` by the first entry of `kind` that applies
 * there and matches it, and says which entry and slot took it, as
 * `index:slot`; undefined if none does. An entry on one element takes the
 * properties it names, with the pinned values if it pins any; a `gone` or
 * `added` entry takes every element inside one of its roots, whatever it is
 * asked about, and names the root if the element is the root, or
 * `inside <root>`.
 */
export function accepting(
  entries: readonly Accepted[],
  where: Where,
  kind: AcceptedKind,
): (found: Found) => string | undefined {
  const candidates = entries.flatMap((entry, index) =>
    entry.kind === kind && applies(entry, where) ? [{ entry, index }] : [],
  );
  return (found) => {
    for (const { entry, index } of candidates) {
      const slot = slotOf(entry, found);
      if (slot !== undefined) return useOf(index, slot);
    }
    return undefined;
  };
}

/**
 * Accepts a difference between the target and the target with the restore,
 * found at `where` on an element inside a root of an `added` entry that
 * applies there, if the entry names the property in `restores`, as
 * `index:restores <property>`; undefined if none does.
 */
export function restoring(
  entries: readonly Accepted[],
  where: Where,
): (difference: Pick<Difference, "key" | "name">) => string | undefined {
  const candidates = entries.flatMap((entry, index) =>
    entry.kind === "added" && applies(entry, where) ? [{ entry, index }] : [],
  );
  return (difference) => {
    const found = candidates.find(
      ({ entry }) =>
        entry.restores?.includes(difference.name) &&
        entry.keys.some((root) => isWithin(difference.key, root)),
    );
    return found && useOf(found.index, RESTORES + difference.name);
  };
}

/** For every entry, whether `ran` could match it and which of its slots `used`, as returned by `accepting` and `restoring`, holds. */
export function usage(
  entries: readonly Accepted[],
  used: ReadonlySet<string>,
  ran: Run,
): readonly Use[] {
  return entries.map((entry, index) => {
    const inRange =
      ran.kinds.includes(entry.kind) &&
      entry.systems.includes(ran.platform) &&
      entry.versions.includes(ran.version) &&
      (entry.scenes === undefined || entry.scenes.some((scene) => ran.scenes.includes(scene)));
    const slots = slotsOf(entry);
    const matched = slots.filter((slot) => used.has(useOf(index, slot)));
    return {
      entry,
      inRange,
      used: matched,
      stale: inRange ? slots.filter((slot) => !matched.includes(slot)) : [],
    };
  });
}

/** A slot of an entry in words, for a problem. */
function labelOf(entry: Accepted, slot: string): string {
  if (entry.kind === "gone") return `${slot} and everything inside it`;
  if (entry.kind !== "added") return `${entry.key} ${slot}`;
  if (!slot.startsWith(RESTORES)) return `${slot} and everything inside it`;
  return `${slot.slice(RESTORES.length)} restored inside ${entry.keys.join(", ")}`;
}

/**
 * Every slot of an entry that `ran` could have matched and that matched
 * nothing over all its scenes and states: the difference is gone, or the
 * entry is wider than what it accepts, and either way it no longer tells
 * users the truth. Each root of a `gone` or `added` entry, which must itself
 * have been found, and each property an `added` entry restores, is held to
 * this on its own.
 */
export function staleEntries(
  entries: readonly Accepted[],
  used: ReadonlySet<string>,
  ran: Run,
): readonly { entry: Accepted; slot: string; label: string }[] {
  return usage(entries, used, ran).flatMap(({ entry, stale }) =>
    stale.map((slot) => ({ entry, slot, label: labelOf(entry, slot) })),
  );
}

const REFERENCE_VERSIONS = new Set(Object.values(REFERENCE_BUILD).map(({ version }) => version));
const isGeometry = (name: string) => name.startsWith("box.");
const repeats = (list: readonly string[]) => new Set(list).size !== list.length;

/** Why an entry cannot stand, one sentence each; none for a sound entry. */
function refusalsOf(entry: Accepted): readonly string[] {
  const found: string[] = [];
  if (entry.systems.length === 0 || repeats(entry.systems))
    found.push("names no system, or one twice.");
  if (entry.versions.length === 0 || repeats(entry.versions))
    found.push("names no version, or one twice.");
  const reference = entry.versions.filter((version) => REFERENCE_VERSIONS.has(version));
  if (reference.length > 0) {
    found.push(
      `names the reference build ${reference.join(", ")}; accepted differences are for a target.`,
    );
  }
  if (!entry.what || !entry.reason || !entry.evidence)
    found.push("lacks what users see, the reason, or the evidence.");
  if (entry.kind === "gone" || entry.kind === "added") {
    if (entry.keys.length === 0 || repeats(entry.keys)) found.push("names no root, or one twice.");
    for (const key of entry.keys) {
      if (entry.keys.some((root) => root !== key && isWithin(key, root))) {
        found.push(`${key} is inside another of its roots.`);
      }
    }
    if (entry.kind === "added" && entry.restores) {
      if (entry.restores.length === 0 || repeats(entry.restores)) {
        found.push("restores no property, or one twice.");
      }
      for (const name of entry.restores.filter(isGeometry)) {
        found.push(
          `restores ${name}, but geometry is accepted only with values pinned for one system.`,
        );
      }
    }
    return found;
  }
  if (entry.names.length === 0 || repeats(entry.names))
    found.push("names no property, or one twice.");
  const pinned = entry.values !== undefined;
  if (pinned && entry.names.length > 1) {
    found.push(
      `pins values for ${entry.names.length} properties; an entry with pinned values names one.`,
    );
  }
  for (const name of entry.names.filter(isGeometry)) {
    if (!pinned || entry.systems.length !== 1) {
      found.push(
        `${name} is geometry, so its entry pins Proton's and the restore's values for one system.`,
      );
    }
  }
  return found;
}

/**
 * Why the entries cannot stand, each as `<keys>: <why>`: an entry must say
 * where it holds and what users see, why, and on what evidence; name the
 * properties or roots it takes, each once; name only targets, since accepted
 * differences are for a target; pin values for one property only; and pin
 * the values of geometry for one system, never letting the restore change it
 * on an `added` entry.
 */
export function refusals(entries: readonly Accepted[]): readonly string[] {
  return entries.flatMap((entry) => {
    const keys =
      entry.kind === "gone" || entry.kind === "added" ? entry.keys.join(", ") : entry.key;
    return refusalsOf(entry).map((why) => `${keys}: ${why}`);
  });
}
