import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/model.ts";
import type { Used } from "../../src/compare/across.ts";
import { REFERENCE_BUILD, TARGET_BUILD } from "../../src/firefox/pins.ts";
import {
  checkInstrument,
  checkKnown,
  checkRepeatable,
  checkTargetBuild,
  elementKeys,
  type InstrumentEvidence,
  knownQuestions,
  SENTINELS,
  TAB_RADIUS,
  targetScope,
} from "../../src/verify/instrument.ts";
import { KNOWN, MAY_PAIR, VALUE_RENAMES } from "../../src/verify/renames.ts";
import { type CaptureSpec, type ElementSpec, makeCapture } from "../helpers/capture.ts";

/** A window that holds every sentinel element, as Proton in 161.0 or Nova in 162.0 draws it. */
type WindowElement = Required<Omit<ElementSpec, "marked">>;

function window(
  design: "proton" | "nova",
  change: (elements: Record<string, WindowElement>) => void = () => {},
  spec: CaptureSpec = {},
) {
  const root = {
    parent: "",
    box: [0, 0, 1280, 800] as [number, number, number, number],
    style: {},
  };
  const elements: Record<string, WindowElement> = { "#main-window": root };
  for (const sentinel of SENTINELS) {
    const element = elements[sentinel.key] ?? {
      parent: "#main-window",
      box: [0, 0, 100, 36],
      style: {},
    };
    elements[sentinel.key] = element;
    if (sentinel.name === "box.height") {
      element.box = [0, 0, 100, design === "proton" ? 36 : 32];
    } else {
      element.style[sentinel.name] =
        design === "proton" ? (sentinel.proton ?? "as in Proton") : (sentinel.nova ?? "as in Nova");
    }
  }
  change(elements);
  return makeCapture(elements, { version: design === "proton" ? "161.0" : "162.0", ...spec });
}

function evidence(overrides: Partial<InstrumentEvidence> = {}): InstrumentEvidence {
  const proton = window("proton");
  return {
    version: "161.0",
    proton,
    protonAgain: window("proton"),
    target: window("nova"),
    recorded: { elements: elementKeys(proton), properties: proton.properties },
    ...overrides,
  };
}

const withoutGeometry = (capture: Capture): Capture => ({
  ...capture,
  elements: capture.elements.map((element) => ({ ...element, box: [0, 0, 0, 0] })),
});

describe("checkInstrument", () => {
  it("accepts repeatable captures of Proton from which the target differs as known", () => {
    expect(checkInstrument(evidence())).toEqual([]);
  });

  it("rejects two captures of Proton that differ", () => {
    const protonAgain = window("proton", (elements) => {
      const root = elements["#main-window"];
      if (root) root.style["min-height"] = "1px";
    });
    const problems = checkInstrument(evidence({ protonAgain }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/Two captures of Proton differ.*#main-window min-height/);
  });

  it("says the same of two captures alone, as asked of a scene", () => {
    const proton = window("proton");
    expect(checkRepeatable(proton, window("proton"))).toEqual([]);
    const again = window("proton", (elements) => {
      const root = elements["#main-window"];
      if (root) root.style["min-height"] = "1px";
    });
    expect(checkRepeatable(proton, again).join()).toMatch(/Two captures of Proton differ/);
    // One element under another key, as when an id says how the scene came about.
    const renamed = window("proton", (elements) => {
      elements["#row-13"] = { parent: "#main-window", box: [0, 0, 1, 1], style: {} };
    });
    const first = window("proton", (elements) => {
      elements["#row-2"] = { parent: "#main-window", box: [0, 0, 1, 1], style: {} };
    });
    expect(checkRepeatable(first, renamed)).toEqual([
      "Two captures of Proton differ: elements only the first has: #row-2. elements only the second has: #row-13.",
    ]);
  });

  it("names the design whose two captures differ", () => {
    const again = window("nova", (elements) => {
      const root = elements["#main-window"];
      if (root) root.style["min-height"] = "1px";
    });
    expect(checkRepeatable(window("nova"), again, "Nova in 162.0").join()).toMatch(
      /^Two captures of Nova in 162\.0 differ: .*#main-window min-height/,
    );
  });

  it("rejects a target that looks like Proton", () => {
    const target = window("proton", () => {}, { version: "162.0" });
    expect(checkInstrument(evidence({ target }))).toHaveLength(SENTINELS.length);
  });

  it("rejects a target whose tab has Proton's corner radius", () => {
    const target = window("nova", (elements) => {
      const tab = elements[TAB_RADIUS.key];
      if (tab) tab.style[TAB_RADIUS.name] = "8px";
    });
    expect(checkInstrument(evidence({ target }))).toEqual([
      "162.0 should change the corner radius of the selected tab from 8px to 24px; measured no difference.",
    ]);
  });

  it("rejects a target that was not captured, or is of the reference build", () => {
    expect(checkInstrument(evidence({ target: undefined }))).toEqual([
      "The target was not captured, so its known differences were not looked for.",
    ]);
    // 161.0 with Nova on makes the known differences too, but is not what is measured.
    const novaIn161 = window("nova", () => {}, { version: "161.0" });
    expect(checkInstrument(evidence({ target: novaIn161 }))).toEqual([
      "The target is of the reference build's version, 161.0.",
    ]);
  });

  it("rejects a sentinel whose key the two builds may not pair", () => {
    const target = window("nova", () => {}, {
      hints: { [TAB_RADIUS.key]: "vbox[part=elsewhere]" },
    });
    const problems = checkInstrument(evidence({ target }));
    expect(problems).toHaveLength(SENTINELS.filter((s) => s.key === TAB_RADIUS.key).length);
    expect(problems[0]).toMatch(/may name another element in 162\.0 than in 161\.0/);
  });

  it("judges the sentinels across the builds, with the known renames left out", () => {
    const withRename = (design: "proton" | "nova") =>
      window(design, (elements) => {
        for (const element of Object.values(elements)) {
          element.style["position-visibility"] =
            design === "proton" ? "anchors-visible" : "anchor-visible";
        }
      });
    const proton = withRename("proton");
    const scope = targetScope(proton, withRename("nova"));
    expect(scope.comparison.differences.map((d) => d.name)).not.toContain("position-visibility");
    expect(scope.used.values).toEqual(VALUE_RENAMES);
    const recorded = { elements: elementKeys(proton), properties: proton.properties };
    expect(
      checkInstrument(
        evidence({
          proton,
          protonAgain: withRename("proton"),
          target: withRename("nova"),
          recorded,
        }),
      ),
    ).toEqual([]);
  });

  it("rejects captures that have lost their geometry", () => {
    const problems = checkInstrument(
      evidence({
        proton: withoutGeometry(window("proton")),
        protonAgain: withoutGeometry(window("proton")),
        target: withoutGeometry(window("nova")),
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/height of the selected tab's box/);
  });

  it("rejects a target difference with other values than the known ones", () => {
    const radius = SENTINELS.find((sentinel) => sentinel.name === "border-top-left-radius");
    if (!radius) throw new Error("The radius sentinel is gone; choose another with fixed values.");
    const target = window("nova", (elements) => {
      const element = elements[radius.key];
      if (element) element.style[radius.name] = "12px";
    });
    const problems = checkInstrument(evidence({ target }));
    expect(problems.some((problem) => problem.includes("8px to 24px; measured 8px to 12px"))).toBe(
      true,
    );
  });

  it("rejects elements and properties other than the recorded ones", () => {
    const full = evidence();
    const recorded = {
      elements: [...(full.recorded?.elements ?? []), "#urlbar"],
      properties: (full.recorded?.properties ?? []).slice(1),
    };
    const problems = checkInstrument(evidence({ recorded }));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/elements.*1 missing, 0 new.*#urlbar/);
    expect(problems[1]).toMatch(/properties.*0 missing, 1 new/);
  });

  it("rejects a system for which nothing is recorded", () => {
    expect(checkInstrument(evidence({ recorded: undefined }))).toHaveLength(1);
  });

  it("rejects captures of Proton of another version or window size", () => {
    // Proton, Proton again, and the target, which is now of the reference build's version.
    expect(checkInstrument(evidence({ version: "162.0" }))).toHaveLength(3);
    const wide = makeCapture({}, { width: 1920 });
    const protonAgain = { ...window("proton"), state: wide.state };
    expect(checkInstrument(evidence({ protonAgain }))).toContain(
      "The window of protonAgain is not the size of Proton's.",
    );
  });
});

describe("checkTargetBuild", () => {
  const proton = makeCapture({});
  const target = makeCapture({}, { version: "162.0" });

  it("accepts a capture of the target build in Proton's window", () => {
    expect(checkTargetBuild(target, TARGET_BUILD.linux, proton)).toEqual([]);
  });

  it("rejects a capture of another version", () => {
    expect(checkTargetBuild(proton, TARGET_BUILD.linux, proton)).toEqual([
      "Expected Firefox 162.0 as the target; the capture is of 161.0.",
    ]);
    expect(checkTargetBuild(target, REFERENCE_BUILD.linux, proton)).toHaveLength(1);
  });

  it("rejects a window of another size than Proton's", () => {
    const wide = makeCapture({}, { version: "162.0", width: 1920 });
    expect(checkTargetBuild(wide, TARGET_BUILD.linux, proton)).toEqual([
      "The window of the target is 1920 by 800; Proton's is 1280 by 800.",
    ]);
  });
});

describe("checkKnown", () => {
  // What 161.0 and 162.0 make of the two spellings on Linux (tested 2026-12-09).
  const reference = [
    { declared: "anchors-visible", computed: "anchors-visible" },
    { declared: "", computed: "anchors-visible" },
  ];
  const target = [
    { declared: "anchor-visible", computed: "anchor-visible" },
    { declared: "anchor-visible", computed: "anchor-visible" },
  ];
  const all: Used = { values: VALUE_RENAMES, properties: [], mayPair: MAY_PAIR, movedUrls: [] };
  const used = [all];

  it("asks about the renames of the target's version only", () => {
    expect(knownQuestions("162.0")).toEqual([
      { name: "position-visibility", value: "anchors-visible" },
      { name: "position-visibility", value: "anchor-visible" },
    ]);
    expect(knownQuestions("163.0")).toEqual(knownQuestions("162.0"));
    expect(knownQuestions("999.0")).toEqual([]);
  });

  it("accepts renames the builds bear out and rows the run used", () => {
    expect(checkKnown({ version: "162.0", reference, target, used })).toEqual([]);
  });

  it("rejects a rename whose new spelling 162.0 does not compute", () => {
    const [rename] = VALUE_RENAMES;
    if (!rename) throw new Error("The rename of 162.0 is gone; choose another.");
    const mistyped = { ...rename, target: "anchor-visibile" };
    const known = { ...KNOWN, values: [mistyped] };
    const problems = checkKnown(
      { version: "162.0", reference, target, used: [{ ...all, values: [mistyped] }] },
      known,
    );
    expect(problems).toEqual([
      expect.stringMatching(/^position-visibility: anchors-visible is not anchor-visibile/),
    ]);
  });

  it("rejects a row that no comparison of the run used", () => {
    const problems = checkKnown({ version: "162.0", reference, target, used: [] });
    expect(problems).toHaveLength(2);
    expect(problems.join()).toMatch(/#searchmode-switcher-panel-list-urlbar\/div:1/);
  });
});
