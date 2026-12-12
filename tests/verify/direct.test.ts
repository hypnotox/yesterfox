import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/model.ts";
import type { Known, MovedUrl, ValueRename } from "../../src/compare/across.ts";
import type { Accepted, Added, NotRestored, Where } from "../../src/verify/accepted.ts";
import {
  assessDirect,
  INSIDE_WRAPPER,
  NEVER_DRAWN,
  type TargetEvidence,
  type TargetKnowledge,
} from "../../src/verify/direct.ts";
import type { Sentinel } from "../../src/verify/instrument.ts";
import type { Unseen } from "../../src/verify/restore.ts";
import { type CaptureSpec, type ElementSpec, makeCapture } from "../helpers/capture.ts";

// One look of the window, in each of the four captures.
interface Look {
  /** Differs between Proton and the target; the sentinel. */
  radius: string;
  /** Differs between Proton and the target. */
  gap: string;
  /** Differs between Proton and the target, on an element whose key the target may shift. */
  button: string;
  /** The same in Proton and the target. */
  pad: string;
  /** An engine keyword the target spells otherwise. */
  visibility: string;
  /** An icon the target has at another URL. */
  icon: string;
  token: string;
}

const OLD_ICON = 'url("chrome://global/skin/media/play.svg")';
const NEW_ICON = 'url("resource://content-accessible/play.svg")';
const PROTON: Look = {
  radius: "8px",
  gap: "2px",
  button: "24px",
  pad: "8px",
  visibility: "anchors-visible",
  icon: OLD_ICON,
  token: "8px",
};
const TARGET: Look = {
  ...PROTON,
  radius: "24px",
  gap: "6px",
  button: "20px",
  visibility: "anchor-visible",
  icon: NEW_ICON,
  token: "24px",
};
const RESTORED: Look = { ...PROTON, visibility: "anchor-visible", icon: NEW_ICON };

const TAB = "#tabs/tab:1/vbox:1";
const SIDEBAR = "#sidebar-box";
const BUTTON = "#nav-bar/toolbarbutton:1";
const PART = "#results/div:1";

const RADIUS: Sentinel = {
  what: "corner radius of the tab",
  key: TAB,
  name: "border-top-left-radius",
  proton: "8px",
  nova: "24px",
};
const WHERE: Where = { platform: "linux", version: "162.0", scene: "idle" };
const WHY = { versions: ["162.0"], reason: "A reason.", evidence: "a test" };
const RENAME: ValueRename = {
  name: "position-visibility",
  reference: "anchors-visible",
  target: "anchor-visible",
  ...WHY,
};
const RENAMES: Known = { values: [RENAME], properties: [], mayPair: [], wrapped: [], added: [] };
const MOVED: MovedUrl = {
  reference: "chrome://global/skin/media/play.svg",
  target: "resource://content-accessible/play.svg",
};

type Elements = Record<string, ElementSpec>;

/** An element that both builds have, so that every capture records `content`, as real ones do. */
const RECORDS_CONTENT: Elements = { "#main-window": { style: { content: "normal" } } };

function elementsOf(look: Look): Elements {
  return {
    [TAB]: {
      style: {
        "border-top-left-radius": look.radius,
        "column-gap": look.gap,
        "position-visibility": look.visibility,
        "--tab-radius": look.token,
      },
    },
    [SIDEBAR]: { style: { "padding-left": look.pad, "position-visibility": look.visibility } },
    [BUTTON]: { style: { "min-height": look.button, "list-style-image": look.icon } },
    [PART]: { marked: true, style: { "background-color": "rgb(1, 2, 3)", "--tab-radius": "24px" } },
  };
}

type Spec = CaptureSpec & { without?: readonly string[] };

/**
 * A capture of a look, with elements changed or added by `change`, and keys
 * left out by `without`. It records the properties of every element, also of
 * those left out.
 */
function windowOf(look: Look, version: string, change: Elements = {}, spec: Spec = {}) {
  const elements = { ...elementsOf(look), ...change };
  const properties = [
    ...new Set(Object.values(elements).flatMap((element) => Object.keys(element.style ?? {}))),
  ].sort();
  for (const key of spec.without ?? []) delete elements[key];
  return makeCapture(elements, { version, properties, ...spec });
}

interface Scene {
  proton?: Look;
  target?: Look;
  restored?: Look;
  /** Elements changed or added in Proton, with and without the restore. */
  inProton?: Elements;
  /** Elements changed or added in Proton with the restore only. */
  inProtonRestored?: Elements;
  /** Elements changed or added in the target, without and with the restore. */
  inTarget?: Elements;
  /** Elements changed or added in the target with the restore only. */
  inRestored?: Elements;
  spec?: { proton?: Spec; target?: Spec; restored?: Spec };
}

function evidenceOf(scene: Scene = {}): TargetEvidence {
  const proton = scene.proton ?? PROTON;
  const targetSpec = scene.spec?.target;
  return {
    proton: windowOf(proton, "161.0", scene.inProton, scene.spec?.proton),
    protonRestored: windowOf(
      proton,
      "161.0",
      { ...scene.inProton, ...scene.inProtonRestored },
      scene.spec?.proton,
    ),
    target: windowOf(scene.target ?? TARGET, "162.0", scene.inTarget, targetSpec),
    targetRestored: windowOf(
      scene.restored ?? RESTORED,
      "162.0",
      { ...scene.inTarget, ...scene.inRestored },
      { ...targetSpec, ...scene.spec?.restored },
    ),
  };
}

const KNOWLEDGE: TargetKnowledge = {
  sentinels: [RADIUS],
  accepted: [],
  unseen: [],
  renames: RENAMES,
  movedUrls: [MOVED],
};

const claim = {
  systems: ["linux"],
  versions: ["162.0"],
  what: "Something users see.",
  reason: "A reason.",
  evidence: "a test",
} as const;
const notRestored = (
  key: string,
  names: string[],
  more: Partial<Pick<NotRestored, "systems" | "versions" | "values">> = {},
): Accepted => ({ ...claim, kind: "notRestored", key, names, ...more });
const gone = (...keys: string[]): Accepted => ({ ...claim, kind: "gone", keys });
const added = (keys: string[], more: Partial<Pick<Added, "restores">> = {}): Accepted => ({
  ...claim,
  kind: "added",
  keys,
  ...more,
});

const assess = (scene: Scene = {}, more: Partial<TargetKnowledge> = {}) =>
  assessDirect(evidenceOf(scene), { ...KNOWLEDGE, ...more }, WHERE);

describe("assessDirect", () => {
  it("passes a target that the restore makes Proton's, across renames and moved URLs", () => {
    const assessment = assess();
    expect(assessment.problems).toEqual([]);
    expect(assessment.differences).toEqual([]);
    expect(assessment.tokens).toEqual([]);
    expect(assessment.scope.map((d) => d.name).sort()).toEqual([
      "border-top-left-radius",
      "column-gap",
      "min-height",
    ]);
    expect(assessment.used).toEqual([
      { values: [RENAME], properties: [], mayPair: [], movedUrls: [MOVED], wrapped: [], added: [] },
      { values: [RENAME], properties: [], mayPair: [], movedUrls: [MOVED], wrapped: [], added: [] },
    ]);
  });

  it("fails without the renames or the moved URLs", () => {
    const unrenamed = assess(
      {},
      { renames: { values: [], properties: [], mayPair: [], wrapped: [], added: [] } },
    );
    expect(unrenamed.problems).toEqual([
      expect.stringMatching(/^With the restore, 162\.0 differs from Proton: .*position-visibility/),
    ]);
    const unmoved = assess({}, { movedUrls: [] });
    expect(unmoved.problems).toEqual([
      `With the restore, 162.0 differs from Proton: ${BUTTON} list-style-image: ${OLD_ICON} / ${NEW_ICON}.`,
    ]);
  });

  it("(a) rejects a restore that adds an element on the target, but not one that removes a pseudo-element", () => {
    const extra = assess({ inRestored: { "#extra": { style: {} } } });
    expect(extra.problems[0]).toMatch(/other elements or properties than 162\.0.*#extra/);

    // Only the target has the pseudo-element, and the restore removes it.
    const pseudo = assess({
      inTarget: { [`${BUTTON}::before`]: { style: {} } },
      spec: { restored: { without: [`${BUTTON}::before`] } },
    });
    expect(pseudo.problems).toEqual([]);
    // Removing one that Proton has fails as an element gone.
    const lost = assess({
      inProton: { [`${BUTTON}::before`]: { style: {} } },
      inTarget: { [`${BUTTON}::before`]: { style: {} } },
      spec: { restored: { without: [`${BUTTON}::before`] } },
    });
    expect(lost.problems).toEqual([
      `Proton has elements that 162.0 with the restore has not: elements only Proton has: ${BUTTON}::before.`,
    ]);
  });

  it("(a) rejects a restore that adds or removes a pseudo-element inside a part left to Nova", () => {
    const pseudo = { [`${PART}::before`]: { marked: true, style: { content: '""' } } };
    const removed = assess({
      inProton: RECORDS_CONTENT,
      inTarget: { ...RECORDS_CONTENT, ...pseudo },
      spec: { restored: { without: [`${PART}::before`] } },
    });
    expect(removed.problems).toEqual([
      `162.0 with the restore has other elements or properties than 162.0: elements only 162.0 has: ${PART}::before.`,
    ]);
    const created = assess({
      inProton: RECORDS_CONTENT,
      inTarget: RECORDS_CONTENT,
      inRestored: pseudo,
    });
    expect(created.problems).toEqual([
      `162.0 with the restore has other elements or properties than 162.0: elements only 162.0 with the restore has: ${PART}::before.`,
    ]);
  });

  it("(b) rejects a token inside a part left to Nova that is not the target's", () => {
    const assessment = assess({
      inRestored: {
        [PART]: {
          marked: true,
          style: { "background-color": "rgb(1, 2, 3)", "--tab-radius": "8px" },
        },
      },
    });
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(
      /left to Nova, tokens differ from 162\.0's.*--tab-radius/,
    );
  });

  it("(c) rejects a restore that reaches into a part left to Nova, and lets the part move", () => {
    const part = (box: [number, number, number, number], display: string) => ({
      [PART]: {
        marked: true,
        box,
        style: { "background-color": "rgb(1, 2, 3)", "--tab-radius": "24px", display },
      },
    });
    const withPart = (restoredBox: [number, number, number, number], display: string) =>
      assess({
        inProton: part([0, 0, 10, 10], "flex"),
        inTarget: part([0, 0, 10, 10], "grid"),
        inRestored: part(restoredBox, display),
      });
    expect(withPart([4, 2, 10, 10], "grid").problems).toEqual([]);
    const reached = withPart([0, 0, 10, 10], "flex");
    expect(reached.problems).toHaveLength(1);
    expect(reached.problems[0]).toMatch(
      /changes a part of the window that is left to Nova.*display/,
    );
  });

  it("(d) rejects every difference from Proton, unless an entry for that system, build, property and values accepts it", () => {
    const left = { restored: { ...RESTORED, gap: "6px" } };
    const unaccepted = assess(left);
    expect(unaccepted.problems).toEqual([
      `With the restore, 162.0 differs from Proton: ${TAB} column-gap: 2px / 6px.`,
    ]);
    expect(unaccepted.differences).toEqual([
      { key: TAB, name: "column-gap", a: "2px", b: "6px", label: "untouched" },
    ]);

    const accepted = assess(left, { accepted: [notRestored(TAB, ["column-gap"])] });
    expect(accepted.problems).toEqual([]);
    expect(accepted.usedAccepted).toEqual(["0:column-gap"]);
    expect(accepted.differences[0]?.accepted).toBe("0:column-gap");
    const pinned = notRestored(TAB, ["column-gap"], { values: { proton: "2px", restored: "6px" } });
    expect(assess(left, { accepted: [pinned] }).problems).toEqual([]);

    for (const other of [
      notRestored(TAB, ["column-gap"], { systems: ["win32"] }),
      notRestored(TAB, ["column-gap"], { versions: ["163.0"] }),
      notRestored(TAB, ["row-gap"]),
      notRestored(TAB, ["column-gap"], { values: { proton: "2px", restored: "4px" } }),
      gone(TAB),
    ]) {
      expect(assess(left, { accepted: [other] }).problems).toHaveLength(1);
    }
  });

  it("(d) judges drift alike, whatever the restore did, and labels how each difference came about", () => {
    const labels = (restored: Partial<Look>, target: Partial<Look> = {}) =>
      assess({
        target: { ...TARGET, ...target },
        restored: { ...RESTORED, ...restored },
      }).differences.map((d) => `${d.name} ${d.label}`);
    // The target keeps its own value.
    expect(labels({ gap: "6px" })).toEqual(["column-gap untouched"]);
    // The restore changes the target's value, but not to Proton's.
    expect(labels({ gap: "4px" })).toEqual(["column-gap changedNotToProton"]);
    // The target has Proton's value, and the restore changes it.
    expect(labels({ pad: "4px" })).toEqual(["padding-left introduced"]);
    // Drift the restore leaves, which the target alone changes.
    expect(labels({ pad: "0px" }, { pad: "0px" })).toEqual(["padding-left untouched"]);
  });

  it("(d) lets an entry take the copies an element's own difference passes on, and nothing else", () => {
    const coloured = (outside: string, inside: string, border: string) => ({
      "#bar": { style: { color: outside, "border-top-color": outside } },
      "#bar/label:1": { parent: "#bar", style: { color: inside, "border-top-color": border } },
    });
    const scene = (inside: string, border: string): Scene => ({
      inProton: coloured("rgb(0, 0, 0)", "rgb(0, 0, 0)", "rgb(0, 0, 0)"),
      inTarget: coloured("rgb(9, 9, 9)", inside, border),
      spec: { proton: { inherited: ["color"] }, target: { inherited: ["color"] } },
    });
    const accepted = [notRestored("#bar", ["color"])];
    // The label inherits the colour, and its border follows it.
    const inherited = assess(scene("rgb(9, 9, 9)", "rgb(9, 9, 9)"), { accepted });
    expect(inherited.problems).toEqual([]);
    expect(inherited.differences.map((d) => `${d.key} ${d.name}`)).toEqual(["#bar color"]);
    // The label's own colour is another change.
    const own = assess(scene("rgb(5, 5, 5)", "rgb(5, 5, 5)"), { accepted });
    expect(own.problems).toEqual([
      "With the restore, 162.0 differs from Proton: #bar/label:1 color: rgb(0, 0, 0) / rgb(5, 5, 5).",
    ]);
  });

  it("(d) leaves out an origin where the element's box size differs too, which is judged by itself", () => {
    const boxed = (width: number, origin: string) => ({
      "#panel": {
        box: [0, 0, width, 10] as [number, number, number, number],
        style: { "transform-origin": origin },
      },
    });
    const resized = assess({
      inProton: boxed(100, "50px 5px"),
      inTarget: boxed(110, "55px 5px"),
    });
    expect(resized.differences.map((d) => d.name)).toEqual(["box.width"]);
    // An origin on a box of Proton's size is a difference of its own.
    const moved = assess({
      inProton: boxed(100, "50px 5px"),
      inTarget: boxed(100, "55px 5px"),
    });
    expect(moved.differences.map((d) => d.name)).toEqual(["transform-origin"]);
  });

  it("(t) rejects a token that differs from Proton's or that the target lacks, and reports one that Proton lacks", () => {
    const off = assess({ restored: { ...RESTORED, token: "12px" } });
    expect(off.problems).toEqual([
      `With the restore, tokens on 162.0 differ from Proton's: ${TAB} --tab-radius: 8px / 12px.`,
    ]);
    expect(off.tokens).toEqual([
      { key: TAB, name: "--tab-radius", a: "8px", b: "12px", label: "changedNotToProton" },
    ]);
    expect(
      assess(
        { restored: { ...RESTORED, token: "12px" } },
        {
          accepted: [notRestored(TAB, ["--tab-radius"])],
        },
      ).problems,
    ).toEqual([]);

    const lacking = assess({ restored: { ...RESTORED, token: "" } });
    expect(lacking.problems).toEqual([
      `With the restore, tokens on 162.0 differ from Proton's: ${TAB} --tab-radius: 8px / .`,
    ]);

    const fresh = assess({
      proton: { ...PROTON, token: "" },
      restored: { ...RESTORED, token: "12px" },
    });
    expect(fresh.problems).toEqual([]);
    expect(fresh.tokensProtonLacks).toEqual([{ key: TAB, name: "--tab-radius", a: "", b: "12px" }]);
  });

  it("(s) rejects an element Proton has and the target lacks, unless a gone entry takes it and what is inside it", () => {
    const missing: Scene = {
      inProton: { "#swatch": { style: {} }, "#swatch/label:1": { style: {} } },
    };
    const unjudged = assess(missing);
    expect(unjudged.problems).toEqual([
      "Proton has elements that 162.0 with the restore has not: elements only Proton has: #swatch; #swatch/label:1.",
    ]);
    expect(unjudged.structure.gone).toEqual([
      { key: "#swatch", root: "#swatch" },
      { key: "#swatch/label:1", root: "#swatch" },
    ]);
    const taken = assess(missing, { accepted: [gone("#swatch")] });
    expect(taken.problems).toEqual([]);
    expect(taken.usedAccepted).toEqual(["0:#swatch", "0:inside #swatch"]);
    expect(assess(missing, { accepted: [added(["#swatch"])] }).problems).toHaveLength(1);
  });

  it("(s) rejects an element only the target has, unless an added entry takes it, and what the restore changes on it unless the entry lets it", () => {
    const fresh = (minHeight: string, y: number): Elements => ({
      "#fresh": {
        box: [0, y, 10, 10],
        style: { "min-height": minHeight, "list-style-image": "none" },
      },
    });
    const scene: Scene = { inTarget: fresh("4px", 0), inRestored: fresh("4px", 3) };
    expect(assess(scene).problems).toEqual([
      "162.0 with the restore has elements that Proton has not: elements only 162.0 with the restore has: #fresh.",
    ]);
    // The restore moves it, which follows from the surroundings.
    expect(assess(scene, { accepted: [added(["#fresh"])] }).problems).toEqual([]);

    const changed: Scene = { inTarget: fresh("4px", 0), inRestored: fresh("0px", 0) };
    const unlet = assess(changed, { accepted: [added(["#fresh"])] });
    expect(unlet.problems).toEqual([
      "The restore changes elements that only 162.0 has: #fresh min-height: 4px / 0px.",
    ]);
    const allowed = assess(changed, {
      accepted: [added(["#fresh"], { restores: ["min-height"] })],
    });
    expect(allowed.problems).toEqual([]);
    expect([...allowed.usedAccepted].sort()).toEqual(["0:#fresh", "0:restores min-height"]);
    expect(allowed.structure.restoredOnAdded).toEqual([
      { key: "#fresh", name: "min-height", a: "4px", b: "0px", accepted: "0:restores min-height" },
    ]);
  });

  it("(s) takes what a paired wrapper wraps without an entry, but not its own pseudo-elements nor what the restore changes inside", () => {
    // The wrapper is paired with Proton's element; only what it wraps is new.
    const wrapper = { "#fresh": { style: { "min-height": "4px" } } };
    const inner = (minHeight: string, after = false): Elements => ({
      ...wrapper,
      "#fresh/image:1": { parent: "#fresh", style: { "min-height": minHeight } },
      ...(after ? { "#fresh::after": { parent: "#fresh", style: { "min-height": "0px" } } } : {}),
    });
    const asWrapper = (capture: Capture): Capture => ({
      ...capture,
      elements: capture.elements.map((element) =>
        element.key === "#fresh" ? { ...element, wrapper: true as const } : element,
      ),
    });
    const judged = (minHeight: string, after = false) => {
      const evidence = evidenceOf({
        inProton: wrapper,
        inTarget: inner("4px", after),
        inRestored: inner(minHeight, after),
      });
      return assessDirect(
        {
          ...evidence,
          target: asWrapper(evidence.target),
          targetRestored: asWrapper(evidence.targetRestored),
        },
        KNOWLEDGE,
        WHERE,
      );
    };
    const passing = judged("4px");
    expect(passing.problems).toEqual([]);
    expect(passing.structure.added).toEqual([
      { key: "#fresh/image:1", root: "#fresh/image:1", accepted: INSIDE_WRAPPER },
    ]);
    expect(judged("0px").problems).toEqual([
      "The restore changes elements that only 162.0 has: #fresh/image:1 min-height: 4px / 0px.",
    ]);
    expect(judged("4px", true).problems).toEqual([
      "162.0 with the restore has elements that Proton has not: elements only 162.0 with the restore has: #fresh::after.",
    ]);
  });

  it("(s) judges the width of an added element, which follows its box, but not the box", () => {
    const fresh = (width: number): Elements => ({
      "#fresh": { box: [0, 0, width, 10], style: { width: `${width}px` } },
    });
    const scene: Scene = {
      inProton: { "#main-window": { style: { width: "1280px" } } },
      inTarget: { "#main-window": { style: { width: "1280px" } }, ...fresh(10) },
      inRestored: fresh(12),
    };
    expect(assess(scene, { accepted: [added(["#fresh"])] }).problems).toEqual([
      "The restore changes elements that only 162.0 has: #fresh width: 10px / 12px.",
    ]);
    const lets = { accepted: [added(["#fresh"], { restores: ["width"] })] };
    expect(assess(scene, lets).problems).toEqual([]);
  });

  it("(s) rejects a pseudo-element the restore removes or creates on an added element, unless the entry lets it change content", () => {
    const fresh: Elements = { "#fresh": { style: {} } };
    const pseudo: Elements = { "#fresh::before": { style: { content: '""' } } };
    const removed: Scene = {
      inProton: RECORDS_CONTENT,
      inTarget: { ...RECORDS_CONTENT, ...fresh, ...pseudo },
      inRestored: fresh,
      spec: { restored: { without: ["#fresh::before"] } },
    };
    const created: Scene = {
      inProton: RECORDS_CONTENT,
      inTarget: { ...RECORDS_CONTENT, ...fresh },
      inRestored: { ...fresh, ...pseudo },
    };
    const unlet = { accepted: [added(["#fresh"])] };
    expect(assess(removed, unlet).problems).toEqual([
      'The restore changes elements that only 162.0 has: #fresh::before content: "" / none.',
    ]);
    expect(assess(created, unlet).problems).toEqual([
      'The restore changes elements that only 162.0 has: #fresh::before content: none / "".',
    ]);
    const lets = { accepted: [added(["#fresh"], { restores: ["content"] })] };
    const allowed = assess(removed, lets);
    expect(allowed.problems).toEqual([]);
    expect(allowed.structure.restoredOnAdded).toEqual([
      {
        key: "#fresh::before",
        name: "content",
        a: '""',
        b: "none",
        accepted: "0:restores content",
      },
    ]);
    expect(assess(created, lets).problems).toEqual([]);
  });

  it("(s) lets an added element inherit what the restore puts back around it", () => {
    const bar = (colour: string): Elements => ({ "#bar": { style: { color: colour } } });
    const fresh = (colour: string): Elements => ({
      "#bar/fresh:1": { parent: "#bar", style: { color: colour } },
    });
    const black = "rgb(0, 0, 0)";
    const grey = "rgb(9, 9, 9)";
    const scene = (inside: string): Scene => ({
      inProton: bar(black),
      inTarget: { ...bar(grey), ...fresh(grey) },
      inRestored: { ...bar(black), ...fresh(inside) },
      spec: { proton: { inherited: ["color"] }, target: { inherited: ["color"] } },
    });
    const accepted = [added(["#bar/fresh:1"])];
    expect(assess(scene(black), { accepted }).problems).toEqual([]);
    expect(assess(scene("rgb(5, 5, 5)"), { accepted }).problems).toEqual([
      "The restore changes elements that only 162.0 has: #bar/fresh:1 color: rgb(9, 9, 9) / rgb(5, 5, 5).",
    ]);
  });

  it("(s) treats a key that names other elements in the two builds as gone and added", () => {
    const shifted: Scene = {
      spec: {
        proton: { hints: { [BUTTON]: "toolbarbutton[data-l10n-id=back]" } },
        target: { hints: { [BUTTON]: "toolbarbutton[data-l10n-id=split]" } },
      },
      // The element now under the key keeps the target's height.
      restored: { ...RESTORED, button: "20px" },
    };
    const unpaired = assess(shifted);
    expect(unpaired.differences).toEqual([]);
    expect(unpaired.problems).toEqual([
      `Proton has elements that 162.0 with the restore has not: elements only Proton has: ${BUTTON}.`,
      `162.0 with the restore has elements that Proton has not: elements only 162.0 with the restore has: ${BUTTON}.`,
    ]);
    expect(assess(shifted, { accepted: [gone(BUTTON), added([BUTTON])] }).problems).toEqual([]);
  });

  it("(s) reports elements of a kind that is never drawn, and judges the rest", () => {
    const head = (tag: string) => ({
      inProton: { [`#head/${tag}:1`]: { style: {} } },
      spec: { proton: { hints: { [`#head/${tag}:1`]: `${tag}[href=chrome://a.css]` } } },
    });
    const link = assess(head("link"));
    expect(link.problems).toEqual([]);
    expect(link.structure.neverDrawn).toEqual(["#head/link:1"]);
    const div = assess(head("div"));
    expect(div.problems).toHaveLength(1);
    expect(div.structure.neverDrawn).toEqual([]);
    expect(NEVER_DRAWN).toEqual([
      "link",
      "command",
      "key",
      "keyset",
      "broadcaster",
      "observes",
      "script",
      "style",
      "template",
      "meta",
      "title",
    ]);
  });

  it("(p) rejects a property only one build records", () => {
    const properties = [
      "border-top-left-radius",
      "column-gap",
      "list-style-image",
      "min-height",
      "padding-left",
      "position-visibility",
      "--tab-radius",
      "background-color",
      "text-wrap-style",
    ];
    const assessment = assess({ spec: { target: { properties } } });
    expect(assessment.problems).toEqual([
      "Proton and 162.0 with the restore record other properties: properties only 162.0 with the restore has: text-wrap-style.",
    ]);
  });

  it("(g) rejects a known difference that is missing, unpaired, not shown by the target, or not put back", () => {
    const missing = assess({ spec: { target: { without: [TAB] } } });
    expect(missing.problems).toContain(
      "The corner radius of the tab cannot be found on Proton, 162.0 and 162.0 with the restore, or not paired across them, so nothing shows it being put back.",
    );
    const unpaired = assess({
      spec: {
        proton: { hints: { [TAB]: "vbox[part=a]" } },
        target: { hints: { [TAB]: "vbox[part=b]" } },
      },
    });
    expect(unpaired.problems).toContain(
      "The corner radius of the tab cannot be found on Proton, 162.0 and 162.0 with the restore, or not paired across them, so nothing shows it being put back.",
    );

    const unchanged = assess({ target: { ...TARGET, radius: "8px" } });
    expect(unchanged.problems).toEqual([
      "162.0 does not change the corner radius of the tab, so nothing shows it being put back.",
    ]);

    const left = assess({ restored: { ...RESTORED, radius: "24px" } });
    expect(left.problems).toContain(
      "The restore no longer puts back the corner radius of the tab on 162.0.",
    );

    const otherValues = assess({ target: { ...TARGET, radius: "20px" } });
    expect(otherValues.problems).toEqual([
      "The corner radius of the tab is 8px on Proton and 20px on 162.0, instead of 8px and 24px.",
    ]);
  });

  it("(h) rejects captures of another window size", () => {
    const assessment = assess({ spec: { target: { width: 1200 }, restored: { width: 1280 } } });
    expect(assessment.problems).toContainEqual(
      expect.stringMatching(/other window sizes.*162\.0 1200×800/),
    );
  });

  it("(i) rejects a target whose parts left to Nova are no longer marked", () => {
    const unmarked = {
      [PART]: { style: { "background-color": "rgb(1, 2, 3)", "--tab-radius": "24px" } },
    };
    const assessment = assess({ inTarget: unmarked });
    expect(assessment.problems).toContain(
      "The parts of the window left to Nova are marked in 161.0 but not in 162.0, so the mark no longer finds them.",
    );
  });

  it("holds the No-op: Proton with the restore is Proton", () => {
    const assessment = assess({
      inProtonRestored: { [SIDEBAR]: { style: { "padding-left": "0px" } } },
    });
    expect(assessment.problems).toEqual([
      expect.stringMatching(/^The restore changes Proton itself: #sidebar-box padding-left/),
    ]);
    expect(assessment.noOp.problems).toEqual(assessment.problems);
  });

  it("lets a pinned unseen difference pass on a hidden element, in the No-op and on the target alike", () => {
    const box = (pad: string, display: string): Elements => ({
      [SIDEBAR]: {
        style: { "padding-left": pad, "position-visibility": "anchors-visible", display },
      },
    });
    const row: Unseen = {
      key: SIDEBAR,
      name: "padding-left",
      values: { proton: "0px", restored: "8px" },
      systems: ["linux"],
      ...WHY,
    };
    const scene = (display: string): Scene => ({
      inProton: box("0px", display),
      inProtonRestored: box("8px", display),
      inTarget: {
        [SIDEBAR]: {
          style: {
            ...box("8px", display)[SIDEBAR]?.style,
            "position-visibility": "anchor-visible",
          },
        },
      },
    });
    const hidden = assess(scene("none"), { unseen: [row] });
    expect(hidden.problems).toEqual([]);
    expect(hidden.usedUnseen).toEqual([row]);
    expect(hidden.differences).toEqual([
      { key: SIDEBAR, name: "padding-left", a: "0px", b: "8px", label: "untouched", unseen: true },
    ]);

    const shown = assess(scene("flex"), { unseen: [row] });
    expect(shown.problems).toHaveLength(2);
    expect(shown.usedUnseen).toEqual([]);
    // Only for the target and the system it names, and only with its values.
    expect(
      assess(scene("none"), { unseen: [{ ...row, versions: ["163.0"] }] }).problems,
    ).toHaveLength(2);
    expect(
      assess(scene("none"), { unseen: [{ ...row, systems: ["darwin"] }] }).problems,
    ).toHaveLength(2);
    const other = { ...row, values: { proton: "0px", restored: "4px" } };
    expect(assess(scene("none"), { unseen: [other] }).problems).toHaveLength(2);
  });

  it("rejects a restore that does nothing on the target", () => {
    const assessment = assess({ restored: TARGET });
    expect(assessment.problems).toEqual([
      expect.stringMatching(/^With the restore, 162\.0 differs from Proton: /),
      expect.stringMatching(/^With the restore, tokens on 162\.0 differ from Proton's: /),
      "The restore no longer puts back the corner radius of the tab on 162.0.",
    ]);
    expect(assessment.differences.every((d) => d.label === "untouched")).toBe(true);
  });
});
