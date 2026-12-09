import { describe, expect, it } from "vitest";
import type { Accepted, Where } from "../../src/verify/accepted.ts";
import type { Sentinel } from "../../src/verify/instrument.ts";
import { assessTarget, type TargetEvidence, type TargetOptions } from "../../src/verify/target.ts";
import { type CaptureSpec, type ElementSpec, makeCapture } from "../helpers/capture.ts";

// One look of the window, in each of the four captures.
interface Look {
  /** Nova changes it in 161; the sentinel. */
  radius: string;
  /** Nova changes it in 161. */
  gap: string;
  /** Nova changes it in 161, on an element whose key the target may shift. */
  button: string;
  /** Changed in the target only, as a Nova rule new in 162 does. */
  pad: string;
  /** Changed in the target only, as an engine keyword renamed. */
  visibility: string;
  token: string;
}

const PROTON: Look = {
  radius: "8px",
  gap: "2px",
  button: "24px",
  pad: "8px",
  visibility: "anchors-visible",
  token: "8px",
};
const NOVA: Look = { ...PROTON, radius: "24px", gap: "6px", button: "20px", token: "24px" };
const TARGET: Look = { ...NOVA, pad: "0px", visibility: "anchor-visible" };
const RESTORED: Look = { ...PROTON, pad: "0px", visibility: "anchor-visible" };

const TAB = "#tabs/tab:1/vbox:1";
const SIDEBAR = "#sidebar-box";
const BUTTON = "#nav-bar/toolbarbutton:1";
const PART = "#results/div:1";

const RADIUS: Sentinel = {
  what: "corner radius of the tab",
  key: TAB,
  name: "border-top-left-radius",
  proton: "8px",
};
const WHERE: Where = { platform: "linux", version: "162.0", scene: "idle" };

type Elements = Record<string, ElementSpec>;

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
    [BUTTON]: { style: { "min-height": look.button } },
    [PART]: { marked: true, style: { "background-color": "rgb(1, 2, 3)", "--tab-radius": "24px" } },
  };
}

/**
 * A capture of a look, with elements changed or added by `change`, and keys
 * left out by `without`. It records the properties of every element, also of
 * those left out.
 */
function windowOf(
  look: Look,
  version: string,
  change: Elements = {},
  spec: CaptureSpec & { without?: readonly string[] } = {},
) {
  const elements = { ...elementsOf(look), ...change };
  const properties = [
    ...new Set(Object.values(elements).flatMap((element) => Object.keys(element.style ?? {}))),
  ].sort();
  for (const key of spec.without ?? []) delete elements[key];
  return makeCapture(elements, { version, properties, ...spec });
}

interface Scene {
  proton?: Look;
  nova?: Look;
  target?: Look;
  restored?: Look;
  /** Elements changed or added in the target, without and with the restore. */
  inTarget?: Elements;
  inRestored?: Elements;
  spec?: { nova?: CaptureSpec; target?: CaptureSpec & { without?: readonly string[] } };
  novaDeclared?: ReadonlyMap<string, ReadonlySet<string>>;
}

function evidenceOf(scene: Scene = {}): TargetEvidence {
  return {
    proton: windowOf(scene.proton ?? PROTON, "161.0"),
    nova: windowOf(scene.nova ?? NOVA, "161.0", {}, scene.spec?.nova),
    target: windowOf(scene.target ?? TARGET, "162.0", scene.inTarget, scene.spec?.target),
    targetRestored: windowOf(
      scene.restored ?? RESTORED,
      "162.0",
      { ...scene.inTarget, ...scene.inRestored },
      scene.spec?.target,
    ),
    novaDeclared: scene.novaDeclared ?? new Map(),
  };
}

const claim = {
  systems: ["linux"],
  versions: ["162.0"],
  what: "Something users see.",
  reason: "A reason.",
  evidence: "a test",
} as const;
const entry = (
  kind: "notRestored" | "novaNew",
  key: string,
  names: string[],
  more: Partial<Pick<Accepted, "systems" | "versions">> = {},
): Accepted => ({ ...claim, kind, key, names, ...more });
const gone = (key: string): Accepted => ({ ...claim, kind: "gone", keys: [key] });

const assess = (
  scene: Scene = {},
  accepted: readonly Accepted[] = [],
  options: TargetOptions = {},
  known: readonly Sentinel[] = [RADIUS],
) => assessTarget(evidenceOf(scene), known, accepted, WHERE, options);

describe("assessTarget", () => {
  it("passes a restore that puts Nova's changes back on the target, and groups the drift it leaves", () => {
    const assessment = assess();
    expect(assessment.problems).toEqual([]);
    expect(assessment.scope.map((d) => d.name).sort()).toEqual([
      "border-top-left-radius",
      "column-gap",
      "min-height",
    ]);
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects).toEqual([]);
    expect(assessment.drift.groups).toEqual([
      {
        name: "position-visibility",
        a: "anchors-visible",
        b: "anchor-visible",
        count: 2,
        keys: [TAB, SIDEBAR],
      },
      { name: "padding-left", a: "8px", b: "0px", count: 1, keys: [SIDEBAR] },
    ]);
  });

  it("passes elements that the target adds or removes outside what Nova changes, and reports them", () => {
    const assessment = assess({
      inTarget: { "#new-button": { style: { "min-height": "4px" } } },
      spec: { target: { without: [SIDEBAR] } },
    });
    expect(assessment.problems).toEqual([]);
    expect(assessment.drift.elementsOnlyInTarget).toEqual(["#new-button"]);
    expect(assessment.drift.elementsOnlyInNova).toEqual([SIDEBAR]);
  });

  it("(a) rejects a restore that adds an element on the target", () => {
    const assessment = assess({ inRestored: { "#extra": { style: {} } } });
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/other elements or properties than 162\.0.*#extra/);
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
      assess({ inTarget: part([0, 0, 10, 10], "grid"), inRestored: part(restoredBox, display) });
    expect(withPart([4, 2, 10, 10], "grid").problems).toEqual([]);
    const reached = withPart([0, 0, 10, 10], "flex");
    expect(reached.problems).toHaveLength(1);
    expect(reached.problems[0]).toMatch(
      /changes a part of the window that is left to Nova.*display/,
    );
  });

  it("(d) rejects what Nova changes and the restore leaves on the target, unless an entry for that system, build and property accepts it", () => {
    const left = { restored: { ...RESTORED, gap: "6px" } };
    const unaccepted = assess(left);
    expect(unaccepted.problems).toEqual([
      `The restore does not put back what Nova changes: ${TAB} column-gap: 2px / 6px.`,
    ]);
    expect(unaccepted.remaining.map((d) => d.name)).toEqual(["column-gap"]);

    const accepted = assess(left, [entry("notRestored", TAB, ["column-gap"])]);
    expect(accepted.problems).toEqual([]);
    expect(accepted.usedAccepted).toEqual(["0:column-gap"]);

    for (const other of [
      entry("notRestored", TAB, ["column-gap"], { systems: ["win32"] }),
      entry("notRestored", TAB, ["column-gap"], { versions: ["161.0"] }),
      entry("notRestored", TAB, ["row-gap"]),
      gone(TAB),
    ]) {
      expect(assess(left, [other]).problems).toHaveLength(1);
    }
  });

  it("(e) rejects a restore that changes drift to neither design's value, and reports Proton's put back over drift", () => {
    const halfway = assess({ restored: { ...RESTORED, pad: "4px" } });
    expect(halfway.problems).toEqual([
      `The restore changes what Nova had not: ${SIDEBAR} padding-left: 8px / 4px.`,
    ]);
    expect(halfway.sideEffects.map((d) => d.name)).toEqual(["padding-left"]);
    expect(halfway.putBackOverDrift).toEqual([]);

    const proton = assess({ restored: { ...RESTORED, pad: "8px" } });
    expect(proton.problems).toEqual([]);
    expect(proton.putBackOverDrift).toEqual([
      { key: SIDEBAR, name: "padding-left", a: "0px", b: "8px" },
    ]);
  });

  it("(e) lets an origin differ where the element's box size differs, which is judged by itself", () => {
    const boxed = (width: number, origin: string) => ({
      "#panel": {
        box: [0, 0, width, 10] as [number, number, number, number],
        style: { "transform-origin": origin },
      },
    });
    const scene = (restoredWidth: number) =>
      evidenceOf({
        inTarget: boxed(120, "60px 5px"),
        inRestored: boxed(restoredWidth, "55px 5px"),
      });
    const proton = boxed(100, "50px 5px");
    const nova = boxed(120, "50px 5px");
    const run = (restoredWidth: number) => {
      const evidence = scene(restoredWidth);
      return assessTarget(
        {
          ...evidence,
          proton: windowOf(PROTON, "161.0", proton),
          nova: windowOf(NOVA, "161.0", nova),
        },
        [RADIUS],
        [entry("notRestored", "#panel", ["box.width"])],
        WHERE,
      );
    };
    const resized = run(110);
    expect(resized.sideEffects).toEqual([]);
    expect(resized.problems).toEqual([]);
    expect(resized.usedAccepted).toEqual(["0:box.width"]);

    // The same origin on a box of Proton's size is a side effect.
    const sameSize = assessTarget(
      {
        ...evidenceOf({ inTarget: boxed(100, "60px 5px"), inRestored: boxed(100, "55px 5px") }),
        proton: windowOf(PROTON, "161.0", boxed(100, "50px 5px")),
        nova: windowOf(NOVA, "161.0", boxed(100, "50px 5px")),
      },
      [RADIUS],
      [],
      WHERE,
    );
    expect(sameSize.sideEffects.map((d) => d.name)).toEqual(["transform-origin"]);

    // Nor does a box that only drifted carry an origin the restore sets.
    const drifted = assessTarget(
      {
        ...evidenceOf({ inTarget: boxed(120, "60px 5px"), inRestored: boxed(120, "0px 5px") }),
        proton: windowOf(PROTON, "161.0", boxed(100, "50px 5px")),
        nova: windowOf(NOVA, "161.0", boxed(100, "50px 5px")),
      },
      [RADIUS],
      [],
      WHERE,
    );
    expect(drifted.sideEffects.map((d) => d.name)).toEqual(["transform-origin"]);

    // As in 162.0's split-view notification: the restore puts the width
    // back, and the height that drifted stays, and the origin follows both.
    const sized = (width: number, height: number, origin: string) => ({
      "#panel": {
        box: [0, 0, width, height] as [number, number, number, number],
        style: { "transform-origin": origin },
      },
    });
    const both = assessTarget(
      {
        ...evidenceOf({
          inTarget: sized(90, 6, "45px 3px"),
          inRestored: sized(100, 6, "50px 3px"),
        }),
        proton: windowOf(PROTON, "161.0", sized(100, 10, "50px 5px")),
        nova: windowOf(NOVA, "161.0", sized(100, 10, "50px 5px")),
      },
      [RADIUS],
      [],
      WHERE,
    );
    expect(both.sideEffects).toEqual([]);
    expect(both.problems).toEqual([]);
  });

  it("(f) rejects what Nova changes on an element the target lacks, unless a gone entry names it", () => {
    const missing = { spec: { target: { without: [BUTTON] } } };
    const unjudged = assess(missing);
    expect(unjudged.problems).toEqual([
      `Nova's change cannot be judged on the target: ${BUTTON} min-height: 24px / 20px.`,
    ]);
    expect(unjudged.unjudged.map((d) => d.key)).toEqual([BUTTON]);

    const taken = assess(missing, [gone(BUTTON)]);
    expect(taken.problems).toEqual([]);
    expect(taken.usedAccepted).toEqual([`0:${BUTTON}`]);
  });

  it("(f) rejects what Nova changes on a key that names another element in the target, unless a gone entry names it", () => {
    const shifted = {
      spec: {
        nova: { hints: { [BUTTON]: "toolbarbutton[data-l10n-id=back]" } },
        target: { hints: { [BUTTON]: "toolbarbutton[data-l10n-id=split]" } },
      },
      // The element now under the key has Nova's height and keeps it.
      restored: { ...RESTORED, button: "20px" },
    };
    const unpaired = assess(shifted);
    expect(unpaired.problems).toEqual([
      `Nova's change cannot be judged on the target: ${BUTTON} min-height: 24px / 20px.`,
    ]);
    expect(unpaired.remaining).toEqual([]);
    expect(unpaired.drift.unpaired).toEqual([BUTTON]);
    expect(assess(shifted, [gone(BUTTON)]).problems).toEqual([]);
  });

  it("(f) rejects what Nova changes on an element that only the target leaves to Nova", () => {
    const assessment = assess({
      inTarget: { [BUTTON]: { marked: true, style: { "min-height": "20px" } } },
    });
    expect(assessment.problems).toEqual([
      `Nova's change cannot be judged on the target: ${BUTTON} min-height: 24px / 20px.`,
    ]);
    expect(assessment.remaining).toEqual([]);
  });

  it("(f) rejects what Nova changes in a property the target does not record", () => {
    const properties = [
      "border-top-left-radius",
      "column-gap",
      "padding-left",
      "position-visibility",
      "--tab-radius",
      "background-color",
    ];
    const assessment = assess({ spec: { target: { properties } } });
    expect(assessment.problems).toEqual([
      `Nova's change cannot be judged on the target: ${BUTTON} min-height: 24px / 20px.`,
    ]);
    expect(assessment.drift.propertiesOnlyInNova).toEqual(["min-height"]);
  });

  it("(g) rejects a known difference that is missing on the target, or that the target does not show", () => {
    const missing = assess({ spec: { target: { without: [TAB] } } });
    expect(missing.problems).toContain(
      "The corner radius of the tab cannot be found on 162.0, or not paired with 161.0's, so nothing shows it being put back.",
    );

    const unchanged = assess({ target: { ...TARGET, radius: "8px" } });
    expect(unchanged.problems).toEqual([
      "162.0 does not change the corner radius of the tab, so nothing shows it being put back there.",
    ]);

    const notInScope = assess({ nova: { ...NOVA, radius: "8px" } });
    expect(notInScope.problems).toEqual([
      "Nova does not change the corner radius of the tab here, so nothing shows it being put back.",
    ]);

    const left = assess({ restored: { ...RESTORED, radius: "24px" } });
    expect(left.problems).toContain(
      "The restore no longer puts back the corner radius of the tab on 162.0.",
    );

    const otherProton = assess({
      proton: { ...PROTON, radius: "6px" },
      restored: { ...RESTORED, radius: "6px" },
    });
    expect(otherProton.problems).toEqual([
      "With the restore, the corner radius of the tab is 6px on 162.0 instead of Proton's 8px.",
    ]);
  });

  it("(h) rejects captures of another window size", () => {
    const evidence = evidenceOf();
    const assessment = assessTarget(
      { ...evidence, target: windowOf(TARGET, "162.0", {}, { width: 1200 }) },
      [RADIUS],
      [],
      WHERE,
    );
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

  it("(j) returns drift that a Nova rule of the target sets, and rejects it only when gated", () => {
    const novaDeclared = new Map([[SIDEBAR, new Set(["padding-left"])]]);
    const reported = assess({ novaDeclared }, [], { gateNovaNew: false });
    expect(reported.problems).toEqual([]);
    expect(reported.novaNew).toEqual([{ key: SIDEBAR, name: "padding-left", a: "8px", b: "0px" }]);

    const gated = assess({ novaDeclared });
    expect(gated.problems).toEqual([
      `A Nova rule that 162.0 has and 161.0 has not changes the window: ${SIDEBAR} padding-left: 8px / 0px.`,
    ]);

    const accepted = assess({ novaDeclared }, [entry("novaNew", SIDEBAR, ["padding-left"])]);
    expect(accepted.problems).toEqual([]);
    expect(accepted.usedAccepted).toEqual(["0:padding-left"]);
    // Asked about also when not gated, so that the entry is not stale.
    expect(
      assess({ novaDeclared }, [entry("novaNew", SIDEBAR, ["padding-left"])], {
        gateNovaNew: false,
      }).usedAccepted,
    ).toEqual(["0:padding-left"]);

    // Drift on a property no Nova rule sets is not Nova-new.
    expect(
      assess({ novaDeclared: new Map([[SIDEBAR, new Set(["padding-right"])]]) }).novaNew,
    ).toEqual([]);
  });

  it("reports what the restore changes where nothing compares it with Proton, without failing", () => {
    const assessment = assess({
      inTarget: {
        "#new-button": { style: { "min-height": "4px" } },
        [SIDEBAR]: { style: { "padding-left": "0px", "anchor-name": "--a" } },
      },
      inRestored: {
        "#new-button": { style: { "min-height": "0px" } },
        [SIDEBAR]: { style: { "padding-left": "0px", "anchor-name": "--b" } },
      },
      spec: {
        nova: { hints: { [BUTTON]: "toolbarbutton[data-l10n-id=back]" } },
        target: { hints: { [BUTTON]: "toolbarbutton[data-l10n-id=split]" } },
      },
    });
    expect(assessment.problems).toEqual([
      `Nova's change cannot be judged on the target: ${BUTTON} min-height: 24px / 20px.`,
    ]);
    expect(assessment.restoredUnjudged).toEqual([
      { key: SIDEBAR, name: "anchor-name", a: "--a", b: "--b" },
      { key: BUTTON, name: "min-height", a: "20px", b: "24px" },
      { key: "#new-button", name: "min-height", a: "4px", b: "0px" },
    ]);
    // What the restore changes on elements and properties Proton has is judged, not listed.
    expect(assess().restoredUnjudged).toEqual([]);
  });

  it("passes token differences across the builds, and reports them", () => {
    const assessment = assess({ restored: { ...RESTORED, token: "12px" } });
    expect(assessment.problems).toEqual([]);
    expect(assessment.tokensOffProton).toEqual([
      { key: TAB, name: "--tab-radius", a: "8px", b: "12px" },
    ]);
  });

  it("rejects a restore that does nothing on the target", () => {
    const assessment = assess({ restored: TARGET });
    expect(assessment.problems).toEqual([
      "The restore no longer puts back the corner radius of the tab on 162.0.",
      expect.stringMatching(/^The restore does not put back what Nova changes: /),
    ]);
    expect(assessment.remaining).toHaveLength(3);
  });
});
