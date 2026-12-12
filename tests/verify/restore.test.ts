import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/model.ts";
import { compareCaptures } from "../../src/compare/compare.ts";
import { SCENES } from "../../src/firefox/scenes.ts";
import {
  assessNoOp,
  RESTORED,
  RESTORED_IN,
  reachedIntoParts,
  staleUnseen,
  UNSEEN,
  type Unseen,
} from "../../src/verify/restore.ts";
import { type ElementSpec, makeCapture } from "../helpers/capture.ts";

describe("UNSEEN", () => {
  // The owner allowed exactly this one exception on 2026-12-09, and on
  // 2026-12-10 extended it to each system's own measured value; it is never
  // published, so a row added or widened here is a change to the owner's
  // decision, not a fix of a failing check.
  it("is exactly the owner's one exception, with each system's own value", () => {
    expect(
      UNSEEN.map(({ key, name, values, systems, versions }) => ({
        key,
        name,
        values,
        systems,
        versions,
      })),
    ).toEqual([
      {
        key: "#sidebar-box",
        name: "padding-left",
        values: { proton: "0px", restored: "8px" },
        systems: ["linux"],
        versions: ["162.0", "163.0", "164.0a1"],
      },
      {
        key: "#sidebar-box",
        name: "padding-left",
        values: { proton: "0px", restored: "5.5px" },
        systems: ["darwin"],
        versions: ["162.0", "163.0", "164.0a1"],
      },
      {
        key: "#sidebar-box",
        name: "padding-left",
        values: { proton: "0px", restored: "6px" },
        systems: ["win32"],
        versions: ["162.0", "163.0", "164.0a1"],
      },
    ]);
  });
});

describe("RESTORED_IN", () => {
  it("has, for every scene, a known difference that only that scene shows", () => {
    expect(Object.keys(RESTORED_IN).sort()).toEqual(Object.keys(SCENES).sort());
    for (const [name, known] of Object.entries(RESTORED_IN)) {
      if (name === "idle") continue;
      expect(known.some((sentinel) => !RESTORED.includes(sentinel))).toBe(true);
    }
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

  it("reports a token that Proton lacks on an element, but does not judge it", () => {
    // Both captures record the same tokens; one Proton lacks is empty there.
    const withToken = (value: string, tabRadius = "8px") =>
      window({
        [ROOT]: {
          style: {
            "background-color": "rgb(0, 202, 219)",
            "--toolbar-bgcolor": "rgb(0, 202, 219)",
            "--new-token": value,
          },
        },
        "#tab": { parent: ROOT, style: { "min-height": "36px", "--tab-radius": tabRadius } },
      });
    const given = assessNoOp(withToken(""), withToken("32px"), new Set());
    expect(given.problems).toEqual([]);
    expect(given.tokensProtonLacks).toEqual([{ key: ROOT, name: "--new-token", a: "", b: "32px" }]);
    // A token Proton has stays judged, also where the restore takes it away.
    const taken = assessNoOp(withToken(""), withToken("", ""), new Set());
    expect(taken.problems).toHaveLength(1);
    expect(taken.problems[0]).toMatch(/#tab --tab-radius: 8px \/ \./);
    expect(taken.tokensProtonLacks).toEqual([]);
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
      systems: ["linux"],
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

    expect(staleUnseen([row], "linux", "162.0", new Set([row]))).toEqual([]);
    expect(staleUnseen([row], "linux", "163.0", new Set())).toEqual([]);
    expect(staleUnseen([row], "darwin", "162.0", new Set())).toEqual([]);
    expect(staleUnseen([row], "linux", "162.0", new Set())).toEqual([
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
