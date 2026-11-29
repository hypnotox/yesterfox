import { describe, expect, it } from "vitest";
import { assessRestore, RESTORED } from "../../src/verify/restore.ts";
import { type ElementSpec, makeCapture } from "../helpers/capture.ts";

type Design = Record<string, string>;
const PROTON: Design = { radius: "8px", close: "24px", height: "36", shadow: "soft", pad: "4px" };
const NOVA: Design = { radius: "24px", close: "20px", height: "32", shadow: "none", pad: "4px" };

/** A window holding the elements the restore is known to put back, drawn with the given values. */
function window(design: Design) {
  const [radius, close, height] = RESTORED;
  if (!radius || !close || !height) throw new Error("Expected three restored sentinels.");
  const elements: Record<string, ElementSpec> = {
    [radius.key]: {
      box: [0, 0, 100, Number(design.height)],
      style: { [radius.name]: design.radius ?? "", "box-shadow": design.shadow ?? "" },
    },
    [close.key]: { style: { [close.name]: design.close ?? "", "padding-top": design.pad ?? "" } },
  };
  return makeCapture(elements);
}

const evidence = (protonRestored: Design, novaRestored: Design) => ({
  proton: window(PROTON),
  nova: window(NOVA),
  protonRestored: window(protonRestored),
  novaRestored: window(novaRestored),
});

describe("assessRestore", () => {
  it("accepts a restore that puts Nova back to Proton and leaves Proton alone", () => {
    const assessment = assessRestore(evidence(PROTON, PROTON));
    expect(assessment.problems).toEqual([]);
    expect(assessment.scope).toHaveLength(4);
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects).toEqual([]);
  });

  it("lists what the restore does not put back, without objecting to it", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, shadow: "none" }));
    expect(assessment.problems).toEqual([]);
    expect(assessment.remaining.map((d) => d.name)).toEqual(["box-shadow"]);
  });

  it("rejects a restore that changes Proton itself", () => {
    const assessment = assessRestore(evidence({ ...PROTON, pad: "0px" }, PROTON));
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/changes Proton itself.*padding-top/);
    expect(assessment.onProton).toHaveLength(1);
  });

  it("rejects a restore that does nothing", () => {
    const assessment = assessRestore(evidence(PROTON, NOVA));
    expect(assessment.problems).toHaveLength(RESTORED.length);
    expect(assessment.remaining).toHaveLength(4);
  });

  it("tells what the restore changes although Nova had not from what it fails to put back", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, pad: "9px" }));
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects.map((d) => d.name)).toEqual(["padding-top"]);
  });
});
