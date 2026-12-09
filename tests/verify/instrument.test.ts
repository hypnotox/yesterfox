import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/model.ts";
import { REFERENCE_BUILD, TARGET_BUILD } from "../../src/firefox/pins.ts";
import {
  checkInstrument,
  checkRepeatable,
  checkTargetBuild,
  elementKeys,
  type InstrumentEvidence,
  SENTINELS,
} from "../../src/verify/instrument.ts";
import { type ElementSpec, makeCapture } from "../helpers/capture.ts";

/** A window that holds every sentinel element, as Proton or as Nova draws it. */
type WindowElement = Required<Omit<ElementSpec, "marked">>;

function window(
  design: "proton" | "nova",
  change: (elements: Record<string, WindowElement>) => void = () => {},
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
  return makeCapture(elements);
}

function evidence(overrides: Partial<InstrumentEvidence> = {}): InstrumentEvidence {
  const proton = window("proton");
  return {
    version: "161.0",
    proton,
    protonAgain: window("proton"),
    nova: window("nova"),
    recorded: { elements: elementKeys(proton), properties: proton.properties },
    ...overrides,
  };
}

const withoutGeometry = (capture: Capture): Capture => ({
  ...capture,
  elements: capture.elements.map((element) => ({ ...element, box: [0, 0, 0, 0] })),
});

describe("checkInstrument", () => {
  it("accepts repeatable captures in which Nova differs as known", () => {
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

  it("rejects a Nova capture that looks like Proton", () => {
    expect(checkInstrument(evidence({ nova: window("proton") }))).toHaveLength(SENTINELS.length);
  });

  it("rejects captures that have lost their geometry", () => {
    const problems = checkInstrument(
      evidence({
        proton: withoutGeometry(window("proton")),
        protonAgain: withoutGeometry(window("proton")),
        nova: withoutGeometry(window("nova")),
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/height of the selected tab's box/);
  });

  it("rejects a Nova difference with other values than the known ones", () => {
    const radius = SENTINELS.find((sentinel) => sentinel.name === "border-top-left-radius");
    if (!radius) throw new Error("The radius sentinel is gone; choose another with fixed values.");
    const nova = window("nova", (elements) => {
      const element = elements[radius.key];
      if (element) element.style[radius.name] = "12px";
    });
    const problems = checkInstrument(evidence({ nova }));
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

  it("rejects captures of another version or window size", () => {
    expect(checkInstrument(evidence({ version: "162.0" }))).toHaveLength(3);
    const wide = makeCapture({}, { width: 1920 });
    const nova = { ...window("nova"), state: wide.state };
    expect(checkInstrument(evidence({ nova }))).toHaveLength(1);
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
