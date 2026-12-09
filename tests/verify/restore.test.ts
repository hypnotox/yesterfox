import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/model.ts";
import { compareCaptures } from "../../src/compare/compare.ts";
import { SCENES } from "../../src/firefox/scenes.ts";
import { type Accepted, accepting } from "../../src/verify/accepted.ts";
import {
  assessNoOp,
  assessRestore,
  RESTORED,
  RESTORED_IN,
  reachedIntoParts,
  staleUnseen,
  type Unseen,
} from "../../src/verify/restore.ts";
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
  offset: "0px",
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

// An element whose outline the restore is accepted to leave as Nova has it.
const LEFT = "#bar/div:1";
const ACCEPTED_HERE: readonly Accepted[] = [
  {
    kind: "notRestored",
    key: LEFT,
    names: ["outline-style"],
    systems: ["linux"],
    versions: ["161.0"],
    what: "The bar's outline stays Nova's.",
    reason: "A rule inside the bar's own tree.",
    evidence: "a test",
  },
];
const accept = accepting(
  ACCEPTED_HERE,
  { platform: "linux", version: "161.0", scene: "idle" },
  "notRestored",
);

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
    [LEFT]: {
      style: { "outline-style": design.sidebar ?? "", "outline-offset": design.offset ?? "" },
    },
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

  it("lists what the restore leaves where it is accepted, without objecting, and says what accepted it", () => {
    const assessment = assessRestore(
      evidence(PROTON, { ...PROTON, sidebar: "none" }),
      RESTORED,
      accept,
    );
    expect(assessment.problems).toEqual([]);
    expect(assessment.remaining.map((d) => d.name)).toEqual(["outline-style"]);
    expect(assessment.usedAccepted).toEqual(["0:outline-style"]);
    expect(assessRestore(evidence(PROTON, PROTON), RESTORED, accept).usedAccepted).toEqual([]);
  });

  it("rejects what the restore leaves where nothing accepts it, and another property of an accepted element", () => {
    const unaccepted = assessRestore(evidence(PROTON, { ...PROTON, sidebar: "none" }));
    expect(unaccepted.problems).toHaveLength(1);
    expect(unaccepted.problems[0]).toMatch(/does not put back.*outline-style/);

    const offset = { ...NOVA, offset: "2px" };
    const other = assessRestore(
      {
        proton: window(PROTON),
        nova: window(offset),
        protonRestored: window(PROTON),
        novaRestored: window({ ...PROTON, sidebar: "none", offset: "2px" }),
      },
      RESTORED,
      accept,
    );
    expect(other.problems).toEqual([
      `The restore does not put back what Nova changes: ${LEFT} outline-offset: 0px / 2px.`,
    ]);
    expect(other.usedAccepted).toEqual(["0:outline-style"]);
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
    type Box = [number, number, number, number];
    const withPart = (design: Design, box: Box, style: Record<string, string>) =>
      makeCapture({ ...elementsOf(design), "#view": { marked: true, box, style } });
    const novas = { display: "grid", width: "100px", right: "0px", height: "40px" };
    const scene = (box: Box, style: Record<string, string>) => ({
      proton: withPart(PROTON, [10, 5, 80, 20], { ...novas, display: "flex" }),
      nova: withPart(NOVA, [4, 0, 100, 40], novas),
      protonRestored: withPart(PROTON, [10, 5, 80, 20], { ...novas, display: "flex" }),
      novaRestored: withPart(PROTON, box, { ...novas, ...style }),
    });
    expect(assessRestore(scene([4, 0, 100, 40], {})).problems).toEqual([]);
    const moved = scene([9, 3, 90, 40], { width: "90px", right: "10px" });
    expect(assessRestore(moved).problems).toEqual([]);
    for (const reached of [
      scene([4, 0, 100, 60], {}),
      scene([4, 0, 100, 40], { display: "flex" }),
      scene([4, 0, 100, 40], { height: "60px" }),
    ]) {
      const { problems, evidence } = assessRestore(reached);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/changes a part of the window that is left to Nova: #view/);
      expect(evidence).toHaveLength(1);
      expect(evidence[0]?.between).toEqual(["Nova", "Nova with the restore"]);
      expect(evidence[0]?.differences.every((d) => d.key === "#view")).toBe(true);
    }
  });

  it("lets a text colour in a part that is left to Nova follow the surroundings, and a paint follow it", () => {
    // The values are as a computed style gives them.
    const [black, purple, red] = ["rgb(0, 0, 0)", "rgb(91, 91, 102)", "rgb(255, 0, 0)"];
    const [faint, tinted, none] = ["rgba(0, 0, 0, 0.27)", "rgba(91, 91, 102, 0.27)", "none"];
    const coloured = (design: Design, outside: string, row: string, paint: string, edge = none) =>
      makeCapture(
        {
          ...elementsOf(design),
          "#bar": { style: { color: outside } },
          "#view": { marked: true, parent: "#bar", style: { color: outside } },
          "#view/row": {
            marked: true,
            parent: "#view",
            style: { color: row, "background-color": paint, "border-style": edge },
          },
        },
        { inherited: ["color"] },
      );
    const scene = (outside: string, row: string, paint: string, edge = none) => ({
      proton: coloured(PROTON, black, black, "rgba(0, 0, 0, 0)"),
      nova: coloured(NOVA, purple, purple, tinted),
      protonRestored: coloured(PROTON, black, black, "rgba(0, 0, 0, 0)"),
      novaRestored: coloured(PROTON, outside, row, paint, edge),
    });
    const problems = (...of: Parameters<typeof scene>) => assessRestore(scene(...of)).problems;
    // As on Windows and macOS: the restore puts the surroundings' text colour
    // back, the row inherits it, and the row's paint is worked out from it.
    expect(problems(black, black, faint)).toEqual([]);
    // A text colour that Nova works out from the inherited one counts as the
    // row's own, and follows the surroundings all the same.
    expect(problems(black, "rgba(0, 0, 0, 0.73)", faint)).toEqual([]);
    // As on Linux: the surroundings keep their colour, so nothing in the
    // part may change colour.
    expect(problems(purple, red, tinted).join()).toMatch(/left to Nova: #view\/row color/);
    expect(problems(purple, purple, faint).join()).toMatch(
      /left to Nova: #view\/row background-color/,
    );
    // Only colours follow a text colour, and only a value that is one colour.
    expect(problems(black, black, faint, "solid").join()).toMatch(
      /left to Nova: #view\/row border-style/,
    );
    expect(problems(black, black, `linear-gradient(${black}, ${faint})`).join()).toMatch(
      /left to Nova: #view\/row background-color/,
    );

    // The chain of other text colours has to reach out of the part. Here it
    // starts or ends inside: the part's own root is recoloured under
    // unchanged surroundings, or a row under a root that keeps its colour.
    const chain = (
      design: Design,
      [outside, root, row]: readonly [string, string, string],
      [size, rowSize]: readonly [string, string] = ["12px", "12px"],
    ) =>
      makeCapture(
        {
          ...elementsOf(design),
          "#bar": { style: { color: outside, "font-size": size } },
          "#view": { marked: true, parent: "#bar", style: { color: root, "font-size": size } },
          "#view/row": {
            marked: true,
            parent: "#view",
            style: { color: row, "font-size": rowSize },
          },
        },
        { inherited: ["color", "font-size"] },
      );
    /** What the check says the restore changes in the part. */
    const reached = (
      ...restored: [readonly [string, string, string], (readonly [string, string])?]
    ) =>
      assessRestore({
        proton: chain(PROTON, [black, black, black]),
        nova: chain(NOVA, [purple, purple, purple]),
        protonRestored: chain(PROTON, [black, black, black]),
        novaRestored: chain(PROTON, ...restored),
      })
        .evidence.find(({ problem }) => problem.includes("left to Nova"))
        ?.differences.map((d) => `${d.key} ${d.name}`);
    expect(reached([black, black, black])).toBeUndefined();
    expect(reached([purple, red, red])).toEqual(["#view color"]);
    expect(reached([black, purple, red])).toEqual(["#view/row color"]);
    // What is merely inherited from outside follows the surroundings whatever
    // it is; the same change made on a row itself does not.
    expect(reached([purple, purple, purple], ["13px", "13px"])).toBeUndefined();
    expect(reached([purple, purple, purple], ["12px", "13px"])).toEqual(["#view/row font-size"]);
  });

  it("puts everything behind a problem into the evidence, also elements that only one capture has", () => {
    const rows = (design: Design, display: string, extra: Record<string, ElementSpec> = {}) =>
      makeCapture({
        ...elementsOf(design),
        ...Object.fromEntries(
          [1, 2, 3, 4, 5].map((n) => [`#view/row:${n}`, { marked: true, style: { display } }]),
        ),
        ...extra,
      });
    const reached = assessRestore({
      proton: rows(PROTON, "flex"),
      nova: rows(NOVA, "grid"),
      protonRestored: rows(PROTON, "flex"),
      novaRestored: rows(PROTON, "block"),
    });
    expect(reached.problems).toHaveLength(1);
    expect(reached.problems[0]).toMatch(/#view\/row:3 display: grid \/ block and 2 more\.$/);
    expect(reached.evidence[0]?.differences).toHaveLength(5);

    // Two captures of Proton whose rows have other keys, as when the list
    // was built differently in the two browsers.
    const renamed = { "#row-9": { marked: true, style: { display: "flex" } } };
    const onProton = assessRestore({
      proton: rows(PROTON, "flex", { "#row-2": { marked: true, style: { display: "flex" } } }),
      nova: rows(NOVA, "grid"),
      protonRestored: rows(PROTON, "flex", renamed),
      novaRestored: rows(PROTON, "grid"),
    });
    expect(onProton.problems).toEqual([
      "The restore changes Proton itself: elements only Proton has: #row-2. elements only Proton with the restore has: #row-9.",
    ]);
    expect(onProton.evidence).toEqual([
      expect.objectContaining({
        between: ["Proton", "Proton with the restore"],
        elementsOnlyInA: ["#row-2"],
        elementsOnlyInB: ["#row-9"],
        differences: [],
      }),
    ]);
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
    expect(outside.problems[0]).toBe(
      "Nova with the restore has other elements or properties than Proton: elements only Proton has: #view/span:1. elements only Nova with the restore has: #view/div:1.",
    );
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

const marked = (...captures: Capture[]) =>
  new Set(
    captures.flatMap((capture) =>
      capture.elements.filter((element) => element.marked).map((element) => element.key),
    ),
  );

describe("assessNoOp", () => {
  const ROOT = "#main-window";
  // Proton's window: the root's colours, as a theme gives them, and a tab.
  const window = (change: Record<string, ElementSpec> = {}, rootColour = "rgb(0, 202, 219)") =>
    makeCapture({
      [ROOT]: { style: { "background-color": rootColour, "--toolbar-bgcolor": rootColour } },
      "#tab": { parent: ROOT, style: { "min-height": "36px", "--tab-radius": "8px" } },
      "#results": { marked: true, style: { display: "flex" } },
      ...change,
    });
  const noOp = (protonRestored: Capture, unseen: readonly Unseen[] = []) => {
    const proton = window();
    return assessNoOp(proton, protonRestored, marked(proton, protonRestored), unseen);
  };

  it("passes a restore that leaves Proton as it is", () => {
    const assessment = noOp(window());
    expect(assessment.problems).toEqual([]);
    expect(assessment.changed.differences).toEqual([]);
  });

  it("rejects a changed value, a changed token, an added element, and a theme's colour taken from the root", () => {
    for (const [restored, what] of [
      [
        window({
          "#tab": { parent: ROOT, style: { "min-height": "32px", "--tab-radius": "8px" } },
        }),
        /#tab min-height: 36px \/ 32px/,
      ],
      [
        window({
          "#tab": { parent: ROOT, style: { "min-height": "36px", "--tab-radius": "4px" } },
        }),
        /#tab --tab-radius: 8px \/ 4px/,
      ],
      [window({ "#extra": { style: {} } }), /elements only Proton with the restore has: #extra/],
      [
        window({}, "rgb(240, 240, 244)"),
        /#main-window background-color: rgb\(0, 202, 219\) \/ rgb\(240, 240, 244\)/,
      ],
    ] as const) {
      const { problems, evidence } = noOp(restored);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^The restore changes Proton itself: /);
      expect(problems[0]).toMatch(what);
      expect(evidence[0]?.between).toEqual(["Proton", "Proton with the restore"]);
    }
  });

  it("leaves the differences inside the parts left to Nova unjudged, but not their elements", () => {
    const inPart = noOp(window({ "#results": { marked: true, style: { display: "grid" } } }));
    expect(inPart.problems).toEqual([]);
    const built = noOp(window({ "#results/row:1": { marked: true, style: {} } }));
    expect(built.problems).toHaveLength(1);
  });

  it("lets a pinned unseen row take a difference only on an element hidden in both captures", () => {
    const box = (pad: string, display: string) => ({
      "#sidebar-box": { style: { "padding-left": pad, display } },
    });
    const row: Unseen = {
      key: "#sidebar-box",
      name: "padding-left",
      values: { proton: "0px", restored: "8px" },
      versions: ["162.0"],
      reason: "A reason.",
      evidence: "a test",
    };
    const judge = (display: string, restored: string, unseen = [row]) =>
      assessNoOp(window(box("0px", display)), window(box(restored, display)), new Set(), unseen);
    const hidden = judge("none", "8px");
    expect(hidden.problems).toEqual([]);
    expect(hidden.usedUnseen).toEqual([row]);
    expect(judge("flex", "8px").problems).toHaveLength(1);
    expect(judge("none", "4px").problems).toHaveLength(1);
    expect(judge("none", "8px", []).problems).toHaveLength(1);

    expect(staleUnseen([row], "162.0", new Set([row]))).toEqual([]);
    expect(staleUnseen([row], "163.0", new Set())).toEqual([]);
    expect(staleUnseen([row], "162.0", new Set())).toEqual([
      "The exception for #sidebar-box padding-left, 0px on Proton and 8px with the restore while hidden, took nothing.",
    ]);
  });
});

describe("reachedIntoParts", () => {
  // What the restore changes in a part, from a design without it (`base`) to
  // the same design with it.
  const reached = (base: Capture, restored: Capture) =>
    reachedIntoParts(compareCaptures(base, restored), base, marked(base, restored));

  it("lets a part that is left to Nova move and change width with the restore, and nothing else", () => {
    type Box = [number, number, number, number];
    const withPart = (box: Box, style: Record<string, string>) =>
      makeCapture({ "#bar": { style: {} }, "#view": { marked: true, box, style } });
    const novas = { display: "grid", width: "100px", right: "0px", height: "40px" };
    const base = withPart([4, 0, 100, 40], novas);
    expect(reached(base, withPart([4, 0, 100, 40], novas))).toEqual([]);
    expect(
      reached(base, withPart([9, 3, 90, 40], { ...novas, width: "90px", right: "10px" })),
    ).toEqual([]);
    for (const [box, style] of [
      [[4, 0, 100, 60], {}],
      [[4, 0, 100, 40], { display: "flex" }],
      [[4, 0, 100, 40], { height: "60px" }],
    ] as const) {
      const found = reached(base, withPart([...box], { ...novas, ...style }));
      expect(found).not.toEqual([]);
      expect(found.every((d) => d.key === "#view")).toBe(true);
    }
  });

  it("lets a text colour in a part that is left to Nova follow the surroundings, and a paint follow it", () => {
    // The values are as a computed style gives them.
    const [black, purple, red] = ["rgb(0, 0, 0)", "rgb(91, 91, 102)", "rgb(255, 0, 0)"];
    const [faint, tinted, none] = ["rgba(0, 0, 0, 0.27)", "rgba(91, 91, 102, 0.27)", "none"];
    const coloured = (outside: string, row: string, paint: string, edge = none) =>
      makeCapture(
        {
          "#bar": { style: { color: outside } },
          "#view": { marked: true, parent: "#bar", style: { color: outside } },
          "#view/row": {
            marked: true,
            parent: "#view",
            style: { color: row, "background-color": paint, "border-style": edge },
          },
        },
        { inherited: ["color"] },
      );
    const nova = coloured(purple, purple, tinted);
    const names = (...restored: Parameters<typeof coloured>) =>
      reached(nova, coloured(...restored)).map((d) => `${d.key} ${d.name}`);
    // As on Windows and macOS: the restore puts the surroundings' text colour
    // back, the row inherits it, and the row's paint is worked out from it.
    expect(names(black, black, faint)).toEqual([]);
    // A text colour that Nova works out from the inherited one counts as the
    // row's own, and follows the surroundings all the same.
    expect(names(black, "rgba(0, 0, 0, 0.73)", faint)).toEqual([]);
    // As on Linux: the surroundings keep their colour, so nothing in the
    // part may change colour.
    expect(names(purple, red, tinted)).toEqual(["#view/row color"]);
    expect(names(purple, purple, faint)).toEqual(["#view/row background-color"]);
    // Only colours follow a text colour, and only a value that is one colour.
    expect(names(black, black, faint, "solid")).toEqual(["#view/row border-style"]);
    expect(names(black, black, `linear-gradient(${black}, ${faint})`)).toEqual([
      "#view/row background-color",
    ]);
  });

  it("lets a text colour follow only along a chain that reaches out of the part", () => {
    const [black, purple, red] = ["rgb(0, 0, 0)", "rgb(91, 91, 102)", "rgb(255, 0, 0)"];
    const chain = (
      [outside, root, row]: readonly [string, string, string],
      [size, rowSize]: readonly [string, string] = ["12px", "12px"],
    ) =>
      makeCapture(
        {
          "#bar": { style: { color: outside, "font-size": size } },
          "#view": { marked: true, parent: "#bar", style: { color: root, "font-size": size } },
          "#view/row": {
            marked: true,
            parent: "#view",
            style: { color: row, "font-size": rowSize },
          },
        },
        { inherited: ["color", "font-size"] },
      );
    const nova = chain([purple, purple, purple]);
    const names = (...restored: Parameters<typeof chain>) =>
      reached(nova, chain(...restored)).map((d) => `${d.key} ${d.name}`);
    expect(names([black, black, black])).toEqual([]);
    // The part's own root is recoloured under unchanged surroundings, or a
    // row under a root that keeps its colour.
    expect(names([purple, red, red])).toEqual(["#view color"]);
    expect(names([black, purple, red])).toEqual(["#view/row color"]);
    // What is merely inherited from outside follows the surroundings whatever
    // it is; the same change made on a row itself does not.
    expect(names([purple, purple, purple], ["13px", "13px"])).toEqual([]);
    expect(names([purple, purple, purple], ["12px", "13px"])).toEqual(["#view/row font-size"]);
  });
});
