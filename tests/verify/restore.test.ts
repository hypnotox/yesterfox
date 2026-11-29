import { describe, expect, it } from "vitest";
import { SCENES } from "../../src/firefox/scenes.ts";
import { assessRestore, NOT_RESTORED, RESTORED, RESTORED_IN } from "../../src/verify/restore.ts";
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
  sidebar: "solid",
};
const NOVA: Design = {
  ...PROTON,
  radius: "24px",
  close: "20px",
  height: "32",
  shadow: "none",
  token: "24px",
  gap: "6px",
  sidebar: "none",
};

/** The elements the restore is known to put back or to leave, drawn with the given values. */
function elementsOf(design: Design) {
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
    [NOT_RESTORED[0] as string]: { style: { "outline-style": design.sidebar ?? "" } },
  };
  return elements;
}

const window = (design: Design) => makeCapture(elementsOf(design));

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
    expect(assessment.scope).toHaveLength(6);
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects).toEqual([]);
  });

  it("lists what the restore leaves on the elements it is known not to restore, without objecting", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, sidebar: "none" }));
    expect(assessment.problems).toEqual([]);
    expect(assessment.remaining.map((d) => d.name)).toEqual(["outline-style"]);
  });

  it("rejects a restore that leaves one of Nova's differences anywhere else", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, gap: "6px" }));
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/does not put back.*column-gap/);
  });

  it("rejects a restore that changes Proton itself", () => {
    const assessment = assessRestore(evidence({ ...PROTON, pad: "0px" }, PROTON));
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/changes Proton itself.*padding-top/);
  });

  it("rejects a restore that does nothing", () => {
    const assessment = assessRestore(evidence(PROTON, NOVA));
    expect(assessment.problems).toHaveLength(RESTORED.length + 2);
    expect(assessment.remaining).toHaveLength(6);
  });

  it("rejects a restore that changes what Nova had not, and tells it from what is not put back", () => {
    const assessment = assessRestore(evidence(PROTON, { ...PROTON, pad: "9px" }));
    expect(assessment.remaining).toEqual([]);
    expect(assessment.sideEffects.map((d) => d.name)).toEqual(["padding-top"]);
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/changes what Nova had not.*padding-top/);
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

  it("asks of a part that is left to Nova only that it has Nova's tokens", () => {
    const part = (token: string, gap: string) => ({
      "#view": { marked: true, style: { "--tab-radius": token, "column-gap": gap } },
    });
    const withPart = (design: Design, token: string, gap: string) =>
      makeCapture({ ...elementsOf(design), ...part(token, gap) });
    const left = assessRestore({
      proton: withPart(PROTON, "8px", "2px"),
      nova: withPart(NOVA, "24px", "6px"),
      protonRestored: withPart(PROTON, "24px", "6px"),
      novaRestored: withPart(PROTON, "24px", "6px"),
    });
    expect(left.problems).toEqual([]);
    expect(left.remaining).toEqual([]);
    const restored = assessRestore({
      proton: withPart(PROTON, "8px", "2px"),
      nova: withPart(NOVA, "24px", "6px"),
      protonRestored: withPart(PROTON, "8px", "2px"),
      novaRestored: withPart(PROTON, "8px", "6px"),
    });
    expect(restored.problems).toHaveLength(1);
    expect(restored.problems[0]).toMatch(/left to Nova, tokens differ from Nova's.*--tab-radius/);
  });

  it("lets a part that is left to Nova move and change width with the restore, and nothing else", () => {
    const withPart = (design: Design, x: number, height: number, display: string) =>
      makeCapture({
        ...elementsOf(design),
        "#view": { marked: true, box: [x, 0, 100, height], style: { display } },
      });
    const scene = (x: number, height: number, display: string) => ({
      proton: withPart(PROTON, 10, 20, "flex"),
      nova: withPart(NOVA, 4, 40, "grid"),
      protonRestored: withPart(PROTON, 10, 20, "flex"),
      novaRestored: withPart(PROTON, x, height, display),
    });
    expect(assessRestore(scene(4, 40, "grid")).problems).toEqual([]);
    expect(assessRestore(scene(9, 40, "grid")).problems).toEqual([]);
    for (const reached of [scene(4, 60, "grid"), scene(4, 40, "flex")]) {
      const { problems, evidence } = assessRestore(reached);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/changes a part of the window that is left to Nova: #view/);
      expect(evidence).toHaveLength(1);
      expect(evidence[0]?.differences.every((d) => d.key === "#view")).toBe(true);
    }

    // What the part inherits from outside follows the restore too, and so does
    // a paint worked out from the text colour, but only where that differs.
    const coloured = (design: Design, outside: string, row: string, paint: string) =>
      makeCapture(
        {
          ...elementsOf(design),
          "#bar": { style: { color: outside } },
          "#view": { marked: true, parent: "#bar", style: { color: outside } },
          "#view/row": {
            marked: true,
            parent: "#view",
            style: { color: row, "background-color": paint },
          },
        },
        { inherited: ["color"] },
      );
    const [tinted, plain] = ["color(srgb 0.2 0.1 0.3 / 0.27)", "color(srgb 0 0 0 / 0.27)"];
    const inherited = (outside: string, row: string, paint: string) => ({
      proton: coloured(PROTON, "black", "black", "transparent"),
      nova: coloured(NOVA, "purple", "purple", tinted),
      protonRestored: coloured(PROTON, "black", "black", "transparent"),
      novaRestored: coloured(PROTON, outside, row, paint),
    });
    expect(assessRestore(inherited("black", "black", plain)).problems).toEqual([]);
    expect(assessRestore(inherited("black", "red", plain)).problems.join()).toMatch(
      /left to Nova: #view\/row color/,
    );
    expect(assessRestore(inherited("purple", "purple", plain)).problems.join()).toMatch(
      /left to Nova: #view\/row background-color/,
    );
  });

  it("has, for every scene, a known difference that only that scene shows", () => {
    expect(Object.keys(RESTORED_IN).sort()).toEqual(Object.keys(SCENES).sort());
    for (const [name, known] of Object.entries(RESTORED_IN)) {
      if (name === "idle") continue;
      expect(known.some((sentinel) => !RESTORED.includes(sentinel))).toBe(true);
    }
  });

  it("lets the two designs have different elements only in a part that is left to Nova", () => {
    const row = (key: string, marked: boolean) => ({ [key]: { marked, style: {} } });
    const built = (design: Design, key: string, marked: boolean) =>
      makeCapture({ ...elementsOf(design), ...row(key, marked) });
    const scene = (marked: boolean) => ({
      proton: built(PROTON, "#view/span:1", marked),
      nova: built(NOVA, "#view/div:1", marked),
      protonRestored: built(PROTON, "#view/span:1", marked),
      novaRestored: built(PROTON, "#view/div:1", marked),
    });
    expect(assessRestore(scene(true)).problems).toEqual([]);
    const outside = assessRestore(scene(false));
    expect(outside.problems).toHaveLength(1);
    expect(outside.problems[0]).toMatch(/other elements or properties than Proton: #view/);
  });

  it("rejects captures in which the restore seems to add or remove an element", () => {
    const assessment = assessRestore({
      ...evidence(PROTON, PROTON),
      novaRestored: makeCapture({ ...elementsOf(PROTON), "#extra": { marked: true, style: {} } }),
    });
    expect(assessment.problems).toHaveLength(1);
    expect(assessment.problems[0]).toMatch(/other elements or properties than Nova/);
  });

  it("asks for the known differences only where it is told they can be seen", () => {
    const withoutTab = (design: Design) => {
      const elements = elementsOf(design);
      delete elements[(RESTORED[0] as { key: string }).key];
      return makeCapture(elements);
    };
    const scene = {
      proton: withoutTab(PROTON),
      nova: withoutTab(NOVA),
      protonRestored: withoutTab(PROTON),
      novaRestored: withoutTab(PROTON),
    };
    expect(assessRestore(scene, []).problems).toEqual([]);
    expect(assessRestore(scene).problems.join()).toMatch(/Nova does not change the corner radius/);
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
