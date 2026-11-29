import { describe, expect, it } from "vitest";
import { assessRestore, RESTORED } from "../../src/verify/restore.ts";
import { type ElementSpec, makeCapture } from "../helpers/capture.ts";

type Design = Record<string, string>;
const PROTON: Design = {
  radius: "8px",
  close: "24px",
  height: "36",
  shadow: "soft",
  pad: "4px",
  token: "8px",
  gap: "2px",
};
const NOVA: Design = {
  ...PROTON,
  radius: "24px",
  close: "20px",
  height: "32",
  shadow: "none",
  token: "24px",
  gap: "6px",
};

/** A window holding the elements the restore is known to put back, drawn with the given values. */
function window(design: Design) {
  const [radius, close, height, shadow] = RESTORED;
  if (!radius || !close || !height || !shadow) {
    throw new Error("Expected four restored sentinels.");
  }
  const elements: Record<string, ElementSpec> = {
    [radius.key]: {
      box: [0, 0, 100, Number(design.height)],
      style: {
        [radius.name]: design.radius ?? "",
        "column-gap": design.gap ?? "",
        "--tab-radius": design.token ?? "",
      },
    },
    [shadow.key]: { style: { [shadow.name]: design.shadow ?? "" } },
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
    expect(assessment.scope).toHaveLength(5);
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects).toEqual([]);
  });

  it("lists what the restore does not put back, without objecting to it", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, gap: "6px" }));
    expect(assessment.problems).toEqual([]);
    expect(assessment.remaining.map((d) => d.name)).toEqual(["column-gap"]);
  });

  it("rejects a restore that changes Proton itself", () => {
    const assessment = assessRestore(evidence({ ...PROTON, pad: "0px" }, PROTON));
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/changes Proton itself.*padding-top/);
  });

  it("rejects a restore that does nothing", () => {
    const assessment = assessRestore(evidence(PROTON, NOVA));
    expect(assessment.problems).toHaveLength(RESTORED.length + 1);
    expect(assessment.remaining).toHaveLength(5);
  });

  it("tells what the restore changes although Nova had not from what it fails to put back", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, pad: "9px" }));
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects.map((d) => d.name)).toEqual(["padding-top"]);
  });

  it("rejects a restore that leaves a token at another value than Proton's, even where nothing shows it", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, token: "24px" }));
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/tokens still differ.*--tab-radius/);
    expect(assessment.remaining).toEqual([]);
    const leak = assessRestore(evidence({ ...PROTON, token: "0px" }, PROTON));
    expect(leak.problems).toHaveLength(1);
    expect(leak.problems[0]).toMatch(/changes Proton itself.*--tab-radius/);
  });

  it("counts tokens neither as what Nova changes nor as what remains", () => {
    const assessment = assessRestore(evidence(PROTON, PROTON));
    expect(assessment.scope.some((d) => d.name.startsWith("--"))).toBe(false);
  });

  it("rejects a run in which Nova does not make a known difference, since nothing is shown then", () => {
    const assessment = assessRestore({
      ...evidence(PROTON, PROTON),
      nova: window({ ...NOVA, radius: "8px" }),
    });
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/Nova does not change the corner radius/);
  });
});
