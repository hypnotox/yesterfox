// What a restore does, judged on the reference build, where Nova is the only
// thing that differs from Proton.

import type { Capture } from "../capture/model.ts";
import {
  type Comparison,
  compareCaptures,
  type Difference,
  isEmpty,
  ownDifferences,
} from "../compare/compare.ts";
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

// Elements that the restore knowingly leaves with Nova's rules. Anything
// else that Nova changes and the restore does not put back is a failure.
export const NOT_RESTORED: readonly string[] = [
  // The icon of a notification bar and the box around it. Nova places the
  // box with a rule for the inside of the bar's shadow tree
  // (`:host(.infobar) .icon-container`), and a user stylesheet cannot say
  // "inside this kind of element only". On Windows and macOS that moves the
  // icon by up to three pixels.
  "#tabpanel-1/box:1/vbox:1/notification-message:1>>/div:1/div:1",
  "#tabpanel-1/box:1/vbox:1/notification-message:1>>/div:1/div:1/img:1",
];

export interface RestoreEvidence {
  readonly proton: Capture;
  readonly nova: Capture;
  /** Proton with the restore installed. */
  readonly protonRestored: Capture;
  /** Nova with the restore installed. */
  readonly novaRestored: Capture;
}

export interface RestoreAssessment {
  /** What Nova changes, in standard properties and boxes. */
  readonly scope: readonly Difference[];
  /** What Nova changes and the restore does not put back. */
  readonly remaining: readonly Difference[];
  /** What the restore changes although Nova had not. */
  readonly sideEffects: readonly Difference[];
  /** What must not be: nothing if the restore can be relied on as far as it goes. */
  readonly problems: readonly string[];
  /** Everything behind each problem that comes from comparing two captures; a problem names only the first few. */
  readonly evidence: readonly Evidence[];
}

/** What two captures differ in, behind one problem. */
export interface Evidence extends Comparison {
  readonly problem: string;
  /** The two captures compared: `a` is of the first, `b` of the second. */
  readonly between: readonly [string, string];
}

const isTokenValue = (difference: Difference) => difference.name.startsWith("--");
const COLOUR =
  /^(?:(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|transparent|currentcolor)$/i;
const isColour = (value: string) => COLOUR.test(value);

/**
 * Requires that the restore changes nothing on Proton, that with it every
 * recorded token has Proton's value on every element, that it puts back the
 * `known` differences, that it puts back everything else Nova changes except
 * on the elements of `NOT_RESTORED`, and that it changes nothing Nova had
 * not changed.
 *
 * Marked elements are those of the parts of the window that the restore
 * leaves to Nova. Nothing above is asked of them, and only there may the two
 * designs have different elements. With the restore they must have Nova's
 * tokens, as the rules they keep expect, and on Nova be as Nova has them
 * except for what follows from the restored surroundings: see
 * `FOLLOWS_SURROUNDINGS`.
 */
export function assessRestore(
  evidence: RestoreEvidence,
  known: readonly Sentinel[] = RESTORED,
): RestoreAssessment {
  const { proton, nova, protonRestored, novaRestored } = evidence;
  const problems: string[] = [];
  const behind: Evidence[] = [];
  const object = (
    problem: string,
    between: readonly [string, string],
    found: Partial<Comparison>,
  ) => {
    const comparison = { ...NOTHING, ...found };
    problems.push(`${problem}: ${describe(comparison, between)}`);
    behind.push({ problem, between, ...comparison });
  };
  const [PROTON, NOVA] = ["Proton", "Nova"];
  const [PROTON_RESTORED, NOVA_RESTORED] = ["Proton with the restore", "Nova with the restore"];
  const id = (d: Difference) => `${d.key}\n${d.name}`;
  const leftToNova = new Set(
    [proton, nova, protonRestored, novaRestored].flatMap((capture) =>
      capture.elements.filter((element) => element.marked).map((element) => element.key),
    ),
  );
  const elsewhere = (d: Difference) => !leftToNova.has(d.key);

  const onProton = compareCaptures(proton, protonRestored);
  const changed = onProton.differences.filter(elsewhere);
  if (!isEmpty({ ...onProton, differences: changed })) {
    object("The restore changes Proton itself", [PROTON, PROTON_RESTORED], {
      ...onProton,
      differences: changed,
    });
  }

  // A stylesheet neither adds nor removes an element.
  const onNova = compareCaptures(nova, novaRestored);
  const otherThanNovas = { ...onNova, differences: [] };
  if (!isEmpty(otherThanNovas)) {
    object(
      "Nova with the restore has other elements or properties than Nova",
      [NOVA, NOVA_RESTORED],
      otherThanNovas,
    );
  }
  const after = compareCaptures(proton, novaRestored);
  const otherThanProtons = {
    ...after,
    elementsOnlyInA: after.elementsOnlyInA.filter((key) => !leftToNova.has(key)),
    elementsOnlyInB: after.elementsOnlyInB.filter((key) => !leftToNova.has(key)),
    differences: [],
  };
  if (!isEmpty(otherThanProtons)) {
    object(
      "Nova with the restore has other elements or properties than Proton",
      [PROTON, NOVA_RESTORED],
      otherThanProtons,
    );
  }
  const wrongTokens = after.differences.filter((d) => isTokenValue(d) && elsewhere(d));
  if (wrongTokens.length > 0) {
    object("With the restore, tokens still differ from Proton's", [PROTON, NOVA_RESTORED], {
      differences: wrongTokens,
    });
  }
  const inParts = onNova.differences.filter((d) => !elsewhere(d));
  const notNovas = inParts.filter(isTokenValue);
  if (notNovas.length > 0) {
    object(
      "In a part of the window that is left to Nova, tokens differ from Nova's",
      [NOVA, NOVA_RESTORED],
      { differences: notNovas },
    );
  }
  const otherTextColour = new Set(
    onNova.differences.filter((d) => d.name === "color").map((d) => d.key),
  );
  const inheritsFrom = new Map(
    nova.elements.map((element) => [element.key, nova.elements[element.parent]?.key]),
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
  const reached = ownDifferences(onNova, nova).filter(
    (d) =>
      !elsewhere(d) &&
      !isTokenValue(d) &&
      !FOLLOWS_SURROUNDINGS.includes(d.name) &&
      !followsColour(d),
  );
  if (reached.length > 0) {
    object("The restore changes a part of the window that is left to Nova", [NOVA, NOVA_RESTORED], {
      differences: reached,
    });
  }

  const scope = compareCaptures(proton, nova).differences.filter((d) => !isTokenValue(d));
  const inScope = new Set(scope.map(id));
  const afterStandard = after.differences.filter((d) => !isTokenValue(d) && elsewhere(d));
  const remaining = afterStandard.filter((d) => inScope.has(id(d)));
  const sideEffects = afterStandard.filter((d) => !inScope.has(id(d)));

  const stillDiffers = new Set(afterStandard.map(id));
  for (const sentinel of known) {
    const known = `${sentinel.key}\n${sentinel.name}`;
    if (!inScope.has(known)) {
      problems.push(
        `Nova does not change the ${sentinel.what} here, so nothing shows it being put back.`,
      );
    } else if (stillDiffers.has(known)) {
      problems.push(`The restore no longer puts back the ${sentinel.what}.`);
    }
  }
  if (sideEffects.length > 0) {
    object("The restore changes what Nova had not", [PROTON, NOVA_RESTORED], {
      differences: sideEffects,
    });
  }
  const unexpected = ownDifferences({ ...after, differences: remaining }, proton).filter(
    (d) => !NOT_RESTORED.includes(d.key),
  );
  if (unexpected.length > 0) {
    object("The restore does not put back what Nova changes", [PROTON, NOVA_RESTORED], {
      differences: unexpected,
    });
  }
  return { scope, remaining, sideEffects, problems, evidence: behind };
}

const NOTHING: Comparison = {
  elementsOnlyInA: [],
  elementsOnlyInB: [],
  propertiesOnlyInA: [],
  propertiesOnlyInB: [],
  differences: [],
};

/** The first three of each kind of thing that two captures differ in. */
function describe(found: Comparison, [first, second]: readonly [string, string]): string {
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
