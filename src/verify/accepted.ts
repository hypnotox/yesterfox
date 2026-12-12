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

// What 162.0's restore leaves on each system, from the restore reports of
// each system's job of a Reference run. Values that differ from system to
// system are pinned for each, as the hosted runner measured them: a Linux
// desktop with other fonts sets the notification bar otherwise (the icon at
// 116/99 and the button's box 38/26 high there, 2026-12-09).
const RUN_LINUX_MACOS = "Reference run 48428914497 (34f4ad0, 2026-12-10)";
// Windows' restore check stopped in that run. Two later runs, of 34f4ad0's
// generator and check with Windows' browser profiles moved off drive C:,
// reported the same differences, elements, and values.
const RUN_WINDOWS = "Reference runs 48562425375 (0cf6a64) and 48565477150 (edf00f1), 2026-12-10";
const RUN_OF: Readonly<Record<Platform, string>> = {
  linux: RUN_LINUX_MACOS,
  darwin: RUN_LINUX_MACOS,
  win32: RUN_WINDOWS,
};
const JOB: Readonly<Record<Platform, string>> = {
  linux: "Linux",
  darwin: "macOS",
  win32: "Windows",
};
const EVERY_SYSTEM: readonly Platform[] = ["linux", "darwin", "win32"];
/** Where a report holds the evidence: the jobs of `systems`, grouped by the run each was read from. */
const inRun = (report: string, systems: readonly Platform[] = EVERY_SYSTEM) => {
  const runs = [...new Set(systems.map((system) => RUN_OF[system]))];
  const jobs = runs.map((run) => {
    const names = systems.filter((system) => RUN_OF[system] === run).map((system) => JOB[system]);
    return `the ${names.join(" and ")} restore artifacts of ${run}`;
  });
  return `${report} of ${jobs.join(", and of ")}`;
};

const SPLIT_VIEW = ["splitViewNotification"];
const NOTIFICATION = "#tabpanel-1/box:1/vbox:1/notification-message:1";
const NOTIFICATION_ICON = `${NOTIFICATION}>>/div:1/div:1`;
const NOTIFICATION_ICON_WHAT =
  "The icon of a notification bar sits at the top of the bar instead of beside its text.";
const NOTIFICATION_ICON_REASON =
  "162.0 places the box around the icon with a rule for the inside of the bar's shadow tree (`.icon-container` under `:host(.infobar)`, in its Nova block), and a user stylesheet cannot say 'inside this kind of element only'.";
const NOTIFICATION_ICON_SOURCE = "chrome://global/content/elements/infobar.css:78-100 in 162.0";
const NOTIFICATION_BUTTON_WHAT =
  "The buttons of a notification bar are Firefox's new buttons, smaller than Proton's.";
const NOTIFICATION_BUTTON_REASON =
  "162.0 builds the bar's buttons as `moz-button`, whose inside is a shadow tree of its own, in place of Proton's `button`; the restore takes Nova's look off the new button, but what sizes Proton's button, such as the margins macOS gives its label, does not reach inside the new one, so the box that holds it has another size than Proton's and sits elsewhere.";

// Elements of the notification bar, and in which states a pinned value shows.
const ICON_BOXES = [NOTIFICATION_ICON, `${NOTIFICATION_ICON}/img:1`];
const BUTTON_SPANS = [`${NOTIFICATION}/span:1`, `${NOTIFICATION}>>/div:1/div:2/span:1`];
const BUTTON_ROW = [`${NOTIFICATION}>>/div:1/div:2`];
const EVERY_STATE = "every state";
const DEFAULT_DARK = "the default and dark states";
const COMPACT = "the compact state";

/** One value pinned in split view: the keys, the property or box name, Proton's value and the restored one, the states that show it, and its cause where the claim's reason is not enough. */
interface SplitViewPin {
  readonly keys: readonly string[];
  readonly name: string;
  readonly proton: string;
  readonly restored: string;
  readonly states: string;
  readonly source: string | undefined;
}
const pin = (
  keys: readonly string[],
  name: string,
  proton: string,
  restored: string,
  states: string,
  source?: string,
): SplitViewPin => ({ keys, name, proton, restored, states, source });

// Where the icon's box sits, by the rule inside the bar's shadow tree.
const ICON_PINS: Readonly<Record<Platform, readonly SplitViewPin[]>> = {
  linux: [
    pin(ICON_BOXES, "box.y", "111.5", "99", DEFAULT_DARK),
    pin(ICON_BOXES, "box.y", "98.5", "86", COMPACT),
  ],
  darwin: [
    pin(ICON_BOXES, "box.y", "103.5", "95.5", DEFAULT_DARK),
    pin(ICON_BOXES, "box.y", "90.5", "82.5", COMPACT),
  ],
  win32: [
    pin(ICON_BOXES, "box.y", "104.5", "96", DEFAULT_DARK),
    pin(ICON_BOXES, "box.y", "91.5", "83", COMPACT),
  ],
};

// What follows from the new button's size: the boxes that hold it, and on
// macOS also the row of the bar's text and buttons, which takes its height.
const MAC_LABEL_MARGINS =
  "chrome://global/skin/button.css in 161.0 on macOS: `.button-text { margin-inline: 3px 2px }`, the 5 px by which Proton's button is wider, on a label the new button holds in its shadow tree";
const BUTTON_PINS: Readonly<Record<Platform, readonly SplitViewPin[]>> = {
  linux: [
    pin(BUTTON_SPANS, "height", "36px", "24px", EVERY_STATE),
    pin(BUTTON_SPANS, "box.height", "36", "24", EVERY_STATE),
    pin(BUTTON_SPANS, "box.y", "101.5", "107.5", DEFAULT_DARK),
    pin(BUTTON_SPANS, "box.y", "88.5", "94.5", COMPACT),
  ],
  darwin: [
    pin(BUTTON_SPANS, "height", "29px", "24px", EVERY_STATE),
    pin(BUTTON_SPANS, "box.height", "29", "24", EVERY_STATE),
    pin(BUTTON_SPANS, "width", "76.15px", "71.15px", EVERY_STATE, MAC_LABEL_MARGINS),
    pin(BUTTON_SPANS, "box.width", "76.15", "71.15", EVERY_STATE, MAC_LABEL_MARGINS),
    pin(BUTTON_SPANS, "box.y", "97", "99.5", DEFAULT_DARK),
    pin(BUTTON_SPANS, "box.y", "84", "86.5", COMPACT),
    pin(BUTTON_ROW, "height", "29px", "26px", EVERY_STATE),
    pin(BUTTON_ROW, "box.height", "29", "26", EVERY_STATE),
    pin(BUTTON_ROW, "box.y", "97", "98.5", DEFAULT_DARK),
    pin(BUTTON_ROW, "box.y", "84", "85.5", COMPACT),
  ],
  win32: [
    pin(BUTTON_SPANS, "height", "30px", "24px", EVERY_STATE),
    pin(BUTTON_SPANS, "box.height", "30", "24", EVERY_STATE),
    pin(BUTTON_SPANS, "box.y", "97.5", "100.5", DEFAULT_DARK),
    pin(BUTTON_SPANS, "box.y", "84.5", "87.5", COMPACT),
  ],
};

/** A `notRestored` entry in split view, for 162.0, on `systems`, with its values pinned. */
const inSplitView = (
  systems: readonly Platform[],
  key: string,
  name: string,
  values: Pinned,
  what: string,
  reason: string,
  evidence: string,
): Accepted => ({
  kind: "notRestored",
  key,
  names: [name],
  values,
  systems,
  versions: ["162.0", "163.0", "164.0a1"],
  scenes: SPLIT_VIEW,
  what,
  reason,
  evidence,
});

/** One entry for each key of each pin, on the one system that measured it. */
const pinnedOn = (
  pins: Readonly<Record<Platform, readonly SplitViewPin[]>>,
  what: string,
  reason: string,
  source?: string,
): Accepted[] =>
  EVERY_SYSTEM.flatMap((system) =>
    pins[system].flatMap(({ keys, name, proton, restored, states, source: own }) =>
      keys.map((key) =>
        inSplitView(
          [system],
          key,
          name,
          { proton, restored },
          what,
          reason,
          [
            ...[source, own].filter((each) => each !== undefined),
            inRun(
              `differences-splitViewNotification-*.json: ${proton} on Proton and ${restored} with the restore in ${states}`,
              [system],
            ),
          ].join("; "),
        ),
      ),
    ),
  );

/** What the restore changes on the notification bar's new button on every system: it undoes Nova's rules for `moz-button`, which round it into a pill with a border and no fill. */
const BUTTON_RESTORES = [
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
];
const addedButton = (
  systems: readonly Platform[],
  restores: readonly string[],
  evidence: string,
): Accepted => ({
  kind: "added",
  keys: [`${NOTIFICATION}/span:1/moz-button:1`],
  restores,
  systems,
  versions: ["162.0", "163.0", "164.0a1"],
  scenes: SPLIT_VIEW,
  what: NOTIFICATION_BUTTON_WHAT,
  reason: NOTIFICATION_BUTTON_REASON,
  evidence,
});

const NEW_MENU_ITEM_REASON =
  "It is a new feature of 162.0, not part of the look; a restore of the look leaves it, and the restore does not change it.";

// Where a difference of Beta 163.0b3 was found: the local run of the check on
// Linux, and the restore artifacts of every system in the Reference run that
// first judged it with these entries.
const in163 = (report: string) =>
  `${report} of npm run verify:restore -- --target 163.0 on Linux and of the Linux, Windows, and macOS restore artifacts of 48970222624 (c263834, 2026-12-12)`;

// Where a difference of Nightly 164.0a1 was found: the local run of the check
// on Linux, and the restore artifacts of every system in the Reference run
// that first judged it.
const in164 = (report: string) =>
  `${report} of npm run verify:restore -- --target 164.0a1 on Linux and of the Linux, Windows, and macOS restore artifacts of 48978963188 (956f161, 2026-12-12)`;

const SYNCED_TABS_MENU_164 =
  "164.0a1 adds items to duplicate a tab group and copy its links, and moves the menu's separators around them; they are new features, which the restore leaves, and it cannot move elements.";
const SYNCED_TABS_MENU_164_SOURCE =
  "chrome://browser/content/browser.xhtml:1130-1168 in 164.0a1, against :1109-1141 in 161.0";

const ACCOUNT_BUTTON_163 =
  "163.0 removes `#fxa-avatar-image` and draws the avatar with the button's own `.toolbarbutton-icon`, setting the image on the button, which its icon and label inherit, and placing the label in the stack's grid; the restore keeps that, since 161's rules for the removed image match nothing there.";
const ACCOUNT_BUTTON_163_SOURCE =
  "chrome://browser/skin/customizableui/panelUI-shared.css:1305-1312 and chrome://browser/content/browser.xhtml:7095-7104 in 163.0b3";

const SIDEBAR_HEADER_163 =
  "163.0 adds a slot for buttons to the sidebar header's shadow tree and gives the title `margin-inline-end: auto` in the header's own stylesheet there, which a user stylesheet cannot reach; the title stays where Proton's is.";
const SIDEBAR_HEADER_163_SOURCE =
  "chrome://browser/content/sidebar/sidebar-panel-header.css:19-27 and sidebar-panel-header.mjs in 163.0b3";

const TAB_GROUP_EDITOR_163 =
  "163.0 removes the separator under the editor's header and puts the colour swatches' placeholder before the name field, so its elements stand at other places; the restore styles them as Proton does but cannot move or bring back elements.";
const TAB_GROUP_EDITOR_163_SOURCE =
  "chrome://browser/content/tabbrowser/tabgroup-menu.mjs:228-240 in 163.0b3, against tabgroup-menu.js:228-252 in 161.0";

export const ACCEPTED: readonly Accepted[] = [
  // The notification bar's icon, by the rule inside its shadow tree; its
  // box sits higher in the default and dark states than in compact.
  inSplitView(
    EVERY_SYSTEM,
    NOTIFICATION_ICON,
    "align-self",
    { proton: "auto", restored: "flex-start" },
    NOTIFICATION_ICON_WHAT,
    NOTIFICATION_ICON_REASON,
    `${NOTIFICATION_ICON_SOURCE}; ${inRun("differences-splitViewNotification-*.json")}`,
  ),
  ...pinnedOn(
    ICON_PINS,
    NOTIFICATION_ICON_WHAT,
    NOTIFICATION_ICON_REASON,
    NOTIFICATION_ICON_SOURCE,
  ),
  // The notification bar's button, rebuilt: Proton's is gone, 162.0's is
  // added, and what holds it follows its size.
  {
    kind: "gone",
    keys: [`${NOTIFICATION}/span:1/button:1`],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    scenes: SPLIT_VIEW,
    what: NOTIFICATION_BUTTON_WHAT,
    reason: NOTIFICATION_BUTTON_REASON,
    evidence: inRun("structure-splitViewNotification-*.json"),
  },
  addedButton(
    ["linux"],
    BUTTON_RESTORES,
    inRun(
      "structure-splitViewNotification-*.json (restoredOnAdded: radius 24 px to 8 px, padding 12 px to 16 px, a fill instead of a border)",
      ["linux"],
    ),
  ),
  // On macOS and Windows the restore also puts Proton's text colour back on
  // the root element, which the new button inherits.
  addedButton(
    ["darwin", "win32"],
    [...BUTTON_RESTORES, "color"],
    inRun(
      "structure-splitViewNotification-*.json (restoredOnAdded: radius 24 px to 8 px, padding 8.25 px to 11 px on macOS and 9 px to 12 px on Windows, a fill instead of a border, and the inherited text colour rgb(22, 20, 35) to Proton's rgb(21, 20, 26) in the default and compact states)",
      ["darwin", "win32"],
    ),
  ),
  ...pinnedOn(BUTTON_PINS, NOTIFICATION_BUTTON_WHAT, NOTIFICATION_BUTTON_REASON),
  // The footer of each page in split view, renamed and rebuilt.
  {
    kind: "gone",
    keys: [
      "#tabpanel-1/box:1/stack:1/split-view-footer:1",
      "#tabpanel-2/box:1/stack:1/split-view-footer:1",
    ],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    scenes: SPLIT_VIEW,
    what: "In split view, the bar with a page's address at the foot of the page is Firefox's new one.",
    reason:
      "162.0 replaces Proton's `split-view-footer` with an `address-footer` element; the restore styles the new one but cannot bring back the old.",
    evidence: inRun("structure-splitViewNotification-*.json"),
  },
  ...(
    [
      [
        ["162.0", "163.0"],
        ["top", "bottom", "left", "right"],
      ],
      // In 164.0a1 the restore leaves its bottom and right as they are (Linux, 2026-12-12).
      [["164.0a1"], ["top", "left"]],
    ] as const
  ).map(
    ([versions, placed]): Added => ({
      kind: "added",
      keys: [
        "#tabpanel-1/box:1/stack:1/address-footer:1",
        "#tabpanel-2/box:1/stack:1/address-footer:1",
      ],
      // Its corners, the colour of its warning icon, and where it sits, as
      // the restore states them over Nova's.
      restores: ["border-top-left-radius", "border-bottom-right-radius", "stroke", ...placed],
      systems: EVERY_SYSTEM,
      versions,
      scenes: SPLIT_VIEW,
      what: "In split view, the bar with a page's address at the foot of the page is Firefox's new one.",
      reason:
        "162.0 replaces Proton's `split-view-footer` with an `address-footer` element; the restore styles the new one but cannot bring back the old.",
      evidence: inRun(
        "structure-splitViewNotification-*.json (restoredOnAdded: corners 12 px to 8 px, the warning icon's colour, and shifts of 1.5 px or less, which show in top only in the compact state)",
      ),
    }),
  ),
  // Closed panels whose elements 162.0 built anew.
  {
    kind: "gone",
    keys: [
      "#tab-group-properties-and-actions/div:1",
      ...["blue", "purple", "cyan", "orange", "yellow", "pink", "green", "gray", "red"].map(
        (colour) => `#tab-group-editor-swatch-${colour}`,
      ),
    ],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    what: "The colour swatches of the tab group editor are Firefox's new ones.",
    reason:
      "162.0 builds the swatches anew, as a `moz-visual-picker`, only when the editor first opens, in place of Proton's radio buttons and their labels; a stylesheet cannot bring the old elements back.",
    evidence: `${inRun("structure-*.json in every scene and state")}; chrome://browser/content/tabbrowser/tabgroup-menu.mjs:752-797 in 162.0`,
  },
  {
    kind: "added",
    keys: ["#tab-group-editor-swatches-placeholder"],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    what: "The colour swatches of the tab group editor are Firefox's new ones.",
    reason:
      "162.0 builds the swatches anew, as a `moz-visual-picker`, only when the editor first opens, in place of Proton's radio buttons and their labels; a stylesheet cannot bring the old elements back.",
    evidence: `${inRun("structure-*.json in every scene and state")}; chrome://browser/content/tabbrowser/tabgroup-menu.mjs:752-797 in 162.0`,
  },
  {
    kind: "gone",
    keys: [
      "#tab-group-editor/panel:1/div:1",
      "#tab-group-editor/panel:1/toolbarseparator:1",
      "#tab-group-editor/panel:1/div:2",
      "#tab-group-properties-and-actions/div:2",
      "#tab-group-properties-and-actions/toolbarseparator:1",
    ],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The tab group editor's header, name field, and colour swatches stand in Firefox 163's order, without the line under the header.",
    reason: TAB_GROUP_EDITOR_163,
    evidence: `${in163("structure-*.json in every scene and state")}; ${TAB_GROUP_EDITOR_163_SOURCE}`,
  },
  {
    kind: "added",
    keys: [
      "#tab-group-editor/panel:1/div:1",
      "#tab-group-editor/panel:1/div:3",
      "#tab-group-properties-and-actions/div:1",
    ],
    // Proton's header and the name field's label, shown again: 163 hides
    // both from sight and keeps them for screen readers.
    restores: [
      "clip-path",
      "height",
      "justify-content",
      "min-height",
      "overflow-x",
      "overflow-y",
      "padding-bottom",
      "padding-top",
      "pointer-events",
      "position",
      "text-align",
      "width",
    ],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The tab group editor's header, name field, and colour swatches stand in Firefox 163's order, without the line under the header.",
    reason: TAB_GROUP_EDITOR_163,
    evidence: `${in163("structure-*.json in every scene and state")} (restoredOnAdded: the header and the name's label shown as Proton shows them); ${TAB_GROUP_EDITOR_163_SOURCE}`,
  },
  {
    kind: "gone",
    keys: [
      "#downloadsPanel-blockedSubview-unblockButton/hbox:1",
      "#downloadsPanel-blockedSubview-deleteButton/hbox:1",
      "#downloadsPanel-privateBrowsing/moz-button-group:1/button:1",
      "#downloadsPanel-privateBrowsing/moz-button-group:1/button:2",
    ],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    what: "In the downloads panel, the buttons for a blocked download and for private downloads are Firefox's new buttons.",
    reason:
      "162.0 builds these buttons as `moz-button`, whose inside is a shadow tree of its own, in place of Proton's `button`; a stylesheet cannot bring the old elements back.",
    evidence: `${inRun("structure-*.json in every scene and state")}; chrome://browser/content/browser.xhtml:3893-3924 in 162.0`,
  },
  {
    kind: "added",
    keys: [
      "#downloadsPanel-blockedSubview-unblockButton>>#main-button",
      "#downloadsPanel-blockedSubview-deleteButton>>#main-button",
      "#downloadsPanel-privateBrowsing-deleteButton",
      "#downloadsPanel-privateBrowsing-acceptButton",
    ],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    what: "In the downloads panel, the buttons for a blocked download and for private downloads are Firefox's new buttons.",
    reason:
      "162.0 builds these buttons as `moz-button`, whose inside is a shadow tree of its own, in place of Proton's `button`; a stylesheet cannot bring the old elements back.",
    evidence: `${inRun("structure-*.json in every scene and state")}; chrome://browser/content/browser.xhtml:3893-3924 in 162.0`,
  },
  {
    kind: "added",
    keys: [
      "#menu_widgetsSidebar",
      "#sidebar-history-context-delete-card",
      "#sidebar-history-context-forget-card-site",
    ],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    what: "Menu items that Firefox 162 adds are there: one in the View menu's list of sidebars, and two in the context menu of the history sidebar.",
    reason:
      "They are new features of 162.0, not part of the look; a restore of the look leaves them, and the restore does not change them.",
    evidence: `${inRun("structure-*.json in every scene and state")}; chrome://browser/content/browser.xhtml:1111-1114 and chrome://browser/content/sidebar/browser-sidebar.js:285 in 162.0`,
  },
  {
    kind: "added",
    keys: ["#menu_findSelection"],
    systems: ["darwin"],
    versions: ["162.0", "163.0", "164.0a1"],
    what: "The Edit menu has the item Use Selection for Find, which Firefox 162 adds.",
    reason: NEW_MENU_ITEM_REASON,
    evidence: `${inRun("structure-*.json in every scene and state", ["darwin"])}; reference/161.0/darwin/elements.txt has no #menu_findSelection; localization/en-US/browser/menubar.ftl:112-114 (menu-edit-find-selection) is new in 162.0, and CustomKeysParent.sys.mjs:169-171 in 162.0 names key_findSelection on macOS only`,
  },
  // A file 162.0 redrew without a switch between the designs, which the
  // restore leaves (rule (vi) of the icons).
  {
    kind: "notRestored",
    key: "chrome://global/skin/icons/pdf.svg",
    names: ["drawing"],
    systems: EVERY_SYSTEM,
    versions: ["162.0", "163.0", "164.0a1"],
    what: "The icon of a PDF file is Firefox's new drawing.",
    reason:
      "162.0 redrew the file in place, with no drawing of Proton's left in it to show, and the restore draws icons only from what their files hold.",
    evidence: `${inRun("icons-target.json (drift)")}; chrome://global/skin/icons/pdf.svg in 161.0 and 162.0`,
  },
  {
    kind: "added",
    keys: [
      "#context-openlinkminiwindow",
      "#context-sep-splitview",
      "#context-sep-search",
      "#trust-icon-tooltip",
      "#trust-icon-tooltip-label",
    ],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "Things Firefox 163 adds are there: an item to open a link in a mini window and two separators in the page's context menu, and a tooltip for the site information icon.",
    reason:
      "They are new features of 163.0, not part of the look; a restore of the look leaves them, and the restore does not change them.",
    evidence: `${in163("structure-*.json in every scene and state")}; chrome://browser/content/browser.xhtml:1422, 1443, 1717, and 6824 in 163.0b3, none of which 161.0 or 162.0 has`,
  },
  {
    kind: "added",
    keys: ["#star-button-animatable-box", "#star-button-sweep"],
    // The colours of the animation follow the accent colour, which the
    // restore puts back to Proton's in the Dark theme.
    restores: ["background-color", "background-image"],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "Bookmarking a page plays Firefox 163's new animation on the star, in Proton's accent colour.",
    reason:
      "163.0 adds elements for an animation of the bookmark star; a restore of the look keeps them, and their colours follow the accent colour that the restore puts back.",
    evidence: `${in163("structure-*.json in every scene and state (restoredOnAdded in the Dark theme)")}; chrome://browser/content/browser.xhtml:7054 and chrome://browser/skin/star-button.css in 163.0b3`,
  },
  {
    kind: "added",
    keys: ["#sidebar-panel-header>>/div:1/slot:1"],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The sidebar's header has room for buttons before its close button, as in Firefox 163.",
    reason: SIDEBAR_HEADER_163,
    evidence: `${in163("structure-*.json in every scene and state")}; ${SIDEBAR_HEADER_163_SOURCE}`,
  },
  {
    kind: "notRestored",
    key: "#sidebar-panel-header>>/div:1/h4:1",
    names: ["margin-right"],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The title of the sidebar's header takes the space up to its buttons, as in Firefox 163; it sits where Proton's does.",
    reason: SIDEBAR_HEADER_163,
    evidence: `${in163("differences-*.json in every scene and state (auto, or the space it takes in the open sidebar)")}; ${SIDEBAR_HEADER_163_SOURCE}`,
  },
  {
    kind: "gone",
    keys: ["#downloadsPanel-blockedSubview/vbox:1/hbox:1/image:1"],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The details of a blocked download show no warning image beside their title, as in Firefox 163.",
    reason:
      "163.0 removes the image beside the title of the blocked download's details; a stylesheet cannot bring an element back.",
    evidence: `${in163("structure-*.json in every scene and state")}; chrome://browser/content/browser.xhtml:4011-4020 in 163.0b3, against :3869-3879 in 161.0`,
  },
  // The account button, which 163.0 rebuilt as a badged toolbar button.
  {
    kind: "notRestored",
    key: "#fxa-toolbar-menu-button",
    names: ["list-style-image"],
    values: { proton: "none", restored: 'url("chrome://browser/skin/fxa/avatar-empty.svg")' },
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The account button shows Proton's avatar, drawn by the button's own icon instead of an image of its own.",
    reason: ACCOUNT_BUTTON_163,
    evidence: `${in163("differences-*.json in every scene and state")}; ${ACCOUNT_BUTTON_163_SOURCE}`,
  },
  {
    kind: "gone",
    keys: [
      "#fxa-avatar-image",
      "#fxa-toolbar-menu-button/stack:1/hbox:1",
      "#fxa-toolbar-menu-button/stack:1/label:1",
    ],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The account button shows Proton's avatar, drawn by the button's own icon instead of an image of its own.",
    reason: ACCOUNT_BUTTON_163,
    evidence: `${in163("structure-*.json in every scene and state")}; ${ACCOUNT_BUTTON_163_SOURCE}`,
  },
  {
    kind: "added",
    keys: ["#fxa-toolbar-menu-button/stack:1/label:2"],
    // The badge, which follows the hidden label in 163's stack, has Proton's
    // colours and corners with the restore.
    restores: [
      "background-color",
      "fill",
      "border-bottom-left-radius",
      "border-bottom-right-radius",
      "border-top-left-radius",
      "border-top-right-radius",
    ],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The account button shows Proton's avatar, drawn by the button's own icon instead of an image of its own.",
    reason: ACCOUNT_BUTTON_163,
    evidence: `${in163("structure-*.json in every scene and state")}; ${ACCOUNT_BUTTON_163_SOURCE}`,
  },
  {
    kind: "notRestored",
    key: "#fxa-toolbar-menu-button/stack:1/image:1",
    names: ["height"],
    values: { proton: "0px", restored: "16px" },
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The account button shows Proton's avatar, drawn by the button's own icon instead of an image of its own.",
    reason: ACCOUNT_BUTTON_163,
    evidence: `${in163("differences-*.json in every scene and state")}; ${ACCOUNT_BUTTON_163_SOURCE}`,
  },
  ...EVERY_SYSTEM.map(
    (system): NotRestored => ({
      kind: "notRestored",
      key: "#fxa-toolbar-menu-button/stack:1/image:1",
      names: ["box.height"],
      values: { proton: "0", restored: "16" },
      systems: [system],
      versions: ["163.0", "164.0a1"],
      what: "The account button shows Proton's avatar, drawn by the button's own icon instead of an image of its own.",
      reason: ACCOUNT_BUTTON_163,
      evidence: `${in163("differences-*.json in every scene and state")}; ${ACCOUNT_BUTTON_163_SOURCE}`,
    }),
  ),
  {
    kind: "notRestored",
    key: "#fxa-avatar-label",
    names: ["grid-column-start", "grid-row-start", "list-style-image", "z-index"],
    systems: EVERY_SYSTEM,
    versions: ["163.0", "164.0a1"],
    what: "The account button's hidden label stands in the second column of the button's stack, where Firefox 163 puts it.",
    reason: ACCOUNT_BUTTON_163,
    evidence: `${in163("differences-*.json in every scene and state")}; ${ACCOUNT_BUTTON_163_SOURCE}`,
  },
  // Files 163.0 redrew without a switch between the designs (rule (vi)).
  ...(
    [
      ["chrome://browser/skin/open-tabs.svg", "The icon for open tabs"],
      [
        "chrome://browser/skin/search-indicator-badge-add.svg",
        "The badge for adding a search engine",
      ],
      [
        "chrome://browser/content/aiwindow/assets/loader.svg",
        "The loading circle of the AI window",
      ],
    ] as const
  ).map(
    ([key, name]): NotRestored => ({
      kind: "notRestored",
      key,
      names: ["drawing"],
      systems: EVERY_SYSTEM,
      versions: ["163.0", "164.0a1"],
      what: `${name} is Firefox 163's new drawing.`,
      reason:
        "163.0 redrew the file in place, with no drawing of Proton's left in it to show, and the restore draws icons only from what their files hold.",
      evidence: `${in163("icons-target.json (drift)")}; ${key} in 161.0 and 163.0b3`,
    }),
  ),
  // The app menu's zoom icons, which 164.0a1 removed (the owner, 2026-12-12).
  ...(
    [
      ["chrome://browser/skin/add-circle-fill.svg", "plus"],
      ["chrome://browser/skin/subtract-circle-fill.svg", "minus"],
    ] as const
  ).map(
    ([key, sign]): NotRestored => ({
      kind: "notRestored",
      key,
      names: ["drawing"],
      systems: EVERY_SYSTEM,
      versions: ["164.0a1"],
      what: `The app menu's zoom button shows Firefox 164's ${sign} on a round background instead of Proton's.`,
      reason:
        "164.0a1 removed the file with Proton's drawing; a drawing that a user stylesheet brings along gets no theme colours in Firefox's own windows, so the restore keeps Firefox 164's.",
      evidence: `${in164("icons-target.json")}; chrome://browser/skin/menupanel.css:13-19 and customizableui/panelUI-shared.css:1848-1867 in 164.0a1, with no ${key.slice(key.lastIndexOf("/") + 1)}`,
    }),
  ),
  // Customize mode's density menu, which 164.0a1 removed with its icons.
  ...[
    "chrome://browser/skin/customizableui/density-normal.svg",
    "chrome://browser/skin/customizableui/density-compact.svg",
    "chrome://browser/skin/customizableui/density-touch.svg",
  ].map(
    (key): NotRestored => ({
      kind: "notRestored",
      key,
      names: ["drawing"],
      systems: EVERY_SYSTEM,
      versions: ["164.0a1"],
      what: "Customize mode has no menu for the toolbar's density, which Firefox 164 replaced with a link to its settings.",
      reason:
        "164.0a1 removed the menu and its icons; a restore of the look cannot bring back elements, and states none of Proton's rules for an icon that is gone.",
      evidence: `${in164("derivation.json (alignment.goneImages)")}; chrome://browser/skin/customizableui/customizeMode.css:342 and chrome://browser/content/browser.xhtml:7506 in 164.0a1, against customizeMode.css:366-376 in 161.0`,
    }),
  ),
  // Nightly's own branding.
  ...(
    [
      ["chrome://branding/content/about-wordmark.svg", "The Firefox wordmark"],
      ["chrome://branding/content/about-logo.svg", "The Firefox logo"],
    ] as const
  ).map(
    ([key, name]): NotRestored => ({
      kind: "notRestored",
      key,
      names: ["drawing"],
      systems: EVERY_SYSTEM,
      versions: ["164.0a1"],
      what: `${name} is Nightly's.`,
      reason:
        "Nightly is branded as Nightly; branding is not part of the look the restore puts back.",
      evidence: `${in164("icons-target.json (drift)")}; ${key} in 161.0 and 164.0a1`,
    }),
  ),
  {
    kind: "notRestored",
    key: "#PanelUI-menu-button/label:1::before",
    names: ["content"],
    values: { proton: '"Firefox"', restored: '"Nightly"' },
    systems: EVERY_SYSTEM,
    versions: ["164.0a1"],
    what: "The app menu button's hidden label names Nightly.",
    reason:
      "Nightly is branded as Nightly; branding is not part of the look the restore puts back.",
    evidence: `${in164("differences-*.json in every scene and state")}; the brand's short name in 164.0a1`,
  },
  // macOS's application menu names the application.
  ...(
    [
      [
        "#menu_setAsDefault/label:1::before",
        "Set Firefox as Default Browser",
        "Set Nightly as Default Browser",
      ],
      ["#menu_mac_hide_app/label:1::before", "Hide Firefox", "Hide Nightly"],
    ] as const
  ).map(
    ([key, proton, restored]): NotRestored => ({
      kind: "notRestored",
      key,
      names: ["content"],
      values: { proton: `"${proton}"`, restored: `"${restored}"` },
      systems: ["darwin"],
      versions: ["164.0a1"],
      what: `The application menu's item "${restored}" names Nightly.`,
      reason:
        "Nightly is branded as Nightly; branding is not part of the look the restore puts back.",
      evidence: `${in164("differences-*.json in every scene and state")}; the brand's short name in 164.0a1`,
    }),
  ),
  {
    kind: "added",
    keys: ["#context-look-up", "#context-sep-look-up"],
    systems: ["darwin"],
    versions: ["164.0a1"],
    what: "On macOS, the page's context menu has Firefox 164's item to look up the selected word.",
    reason:
      "It is a new feature of 164.0a1, not part of the look; a restore of the look leaves it, and the restore does not change it.",
    evidence: `${in164("structure-*.json in every scene and state")}; chrome://browser/content/nsContextMenu.sys.mjs:3074 in 164.0a1, which shows the item on macOS; 161.0 and 163.0b3 have no #context-look-up`,
  },
  // The synced tabs' context menu in the sidebar gains items for tab groups.
  {
    kind: "gone",
    keys: [
      "#sidebar-synced-tabs-context-menu/menuseparator:1",
      "#sidebar-synced-tabs-context-menu/menuseparator:2",
      "#sidebar-synced-tabs-context-menu/menuseparator:3",
    ],
    systems: EVERY_SYSTEM,
    versions: ["164.0a1"],
    what: "The context menu of synced tabs in the sidebar has Firefox 164's items for tab groups, with its separators in other places.",
    reason: SYNCED_TABS_MENU_164,
    evidence: `${in164("structure-*.json in every scene and state")}; ${SYNCED_TABS_MENU_164_SOURCE}`,
  },
  {
    kind: "added",
    keys: [
      "#sidebar-synced-tabs-context-menu/menuseparator:1",
      "#sidebar-synced-tabs-context-menu/menuseparator:2",
      "#sidebar-synced-tabs-context-menu/menuseparator:3",
      "#sidebar-synced-tabs-context-menu/menuseparator:4",
      "#sidebar-synced-tabs-context-duplicate-tab-group",
      "#sidebar-synced-tabs-context-copy-tab-group-links",
    ],
    systems: EVERY_SYSTEM,
    versions: ["164.0a1"],
    what: "The context menu of synced tabs in the sidebar has Firefox 164's items for tab groups, with its separators in other places.",
    reason: SYNCED_TABS_MENU_164,
    evidence: `${in164("structure-*.json in every scene and state")}; ${SYNCED_TABS_MENU_164_SOURCE}`,
  },
  {
    kind: "added",
    keys: ["#context-translate-page", "#context-frameOsPid"],
    systems: EVERY_SYSTEM,
    versions: ["164.0a1"],
    what: "Things Firefox 164 adds are there: an item to translate the page in the page's context menu, and one naming the frame's process in its frame menu.",
    reason:
      "They are new features of 164.0a1, not part of the look; a restore of the look leaves them, and the restore does not change them.",
    evidence: `${in164("structure-*.json in every scene and state")}; chrome://browser/content/browser.xhtml:1719 and 1775 in 164.0a1, which 163.0b3 has not`,
  },
  {
    kind: "added",
    keys: ["#tab-preview-panel/div:2/div:3"],
    // Its text and border follow the panel's text colour, which the restore
    // puts back to Proton's in the Dark theme.
    restores: ["color", "border-top-color"],
    systems: EVERY_SYSTEM,
    versions: ["164.0a1"],
    what: "A tab's preview says when the tab is being shared, as in Firefox 164, in Proton's text colour.",
    reason:
      "164.0a1 adds the notice to the preview; a restore of the look keeps it, and its colours follow the panel's text colour that the restore puts back.",
    evidence: `${in164("structure-*.json in every scene and state (restoredOnAdded in the Dark theme)")}; chrome://browser/content/browser.xhtml:2056-2058 in 164.0a1`,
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
