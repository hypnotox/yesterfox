import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BOX_NAMES } from "../../src/capture/model.ts";
import { AREA_PROPERTY, type AreaId } from "../../src/generate/areas.ts";
import { AREA_IDS } from "../../src/restore/choices.ts";
import {
  areaLabels,
  assessAll,
  assessColours,
  assessCombination,
  coloursShare,
  EXCUSED_ELEMENTS,
  type ExcuseGate,
  LAYOUT_NAMES,
  partsOwn,
} from "../../src/verify/parts.ts";
import { makeCapture } from "../helpers/capture.ts";
import { PROPERTIES, partsState, partsWindow } from "../helpers/parts.ts";

const state = partsState();
const holds: ExcuseGate = { allJoinedHolds: true, containmentHolds: true };
const judge = (
  ticked: readonly AreaId[],
  changes: Parameters<typeof partsWindow>[1] = {},
  gate: ExcuseGate = holds,
  extra: Parameters<typeof partsWindow>[2] = {},
) => assessCombination(state, ticked, partsWindow({ ticked }, changes, extra), gate);

/** Every choice of areas, none included. */
const everyMix: AreaId[][] = [[]];
for (const id of AREA_IDS) everyMix.push(...everyMix.map((mix) => [...mix, id]));

describe("LAYOUT_NAMES", () => {
  it("names only the box and properties that every system's capture records", () => {
    for (const system of ["linux", "win32", "darwin"]) {
      const file = join(import.meta.dirname, "../../reference/161.0", system, "properties.txt");
      const recorded = new Set(readFileSync(file, "utf8").split("\n"));
      const names = [...LAYOUT_NAMES].filter(
        (name) => !(BOX_NAMES as readonly string[]).includes(name),
      );
      expect(names.filter((name) => !recorded.has(name))).toEqual([]);
    }
  });
});

describe("areaLabels", () => {
  it("reads each element's area from the capture", () => {
    const labels = areaLabels(partsWindow({ ticked: [] }));
    expect(labels.get("#tab")).toBe("tabs");
    expect(labels.get("#closed-menu")).toBe("");
  });

  it("refuses a capture that did not record the area", () => {
    expect(() => areaLabels(makeCapture({ "#a": { style: { color: "red" } } }))).toThrow(
      AREA_PROPERTY,
    );
  });
});

describe("assessColours", () => {
  it("passes a combination whose custom properties are the whole restore's", () => {
    const { problems, report } = assessColours(state, partsWindow({ ticked: ["tabs"] }));
    expect(problems).toEqual([]);
    expect(report.tokensChanged).toBeGreaterThan(0);
  });

  it("fails on a custom property that is not the whole restore's, in an area not ticked (R1)", () => {
    const { problems } = assessColours(
      state,
      partsWindow({ ticked: ["tabs"] }, { "#sidebar-box": { "--tab-bg": "nova" } }),
    );
    expect(problems).toEqual([
      expect.stringMatching(/^R1: .*#sidebar-box --tab-bg: proton \/ nova/),
    ]);
  });

  it("fails where the whole restore changes no custom property, which would measure nothing (R6)", () => {
    const vacuous = { ...state, target: partsWindow("target", tokensOf("proton")) };
    expect(assessColours(vacuous, partsWindow({ ticked: [] })).problems).toEqual([
      expect.stringMatching(/^R6: .*no custom property/),
    ]);
  });
});

describe("assessAll", () => {
  it("holds where all parts joined are the whole restore, apart from Yesterfox's own properties", () => {
    expect(assessAll(state)).toMatchObject({ holds: true, problems: [] });
  });

  it("fails on a layout value too (R5)", () => {
    const joined = partsWindow({ ticked: AREA_IDS }, { "#tab": { width: "90px" } });
    const result = assessAll({ ...state, joined });
    expect(result.holds).toBe(false);
    expect(result.problems).toEqual([expect.stringMatching(/^R5: .*#tab width: 100px \/ 90px/)]);
  });
});

describe("assessCombination", () => {
  it("passes every choice of areas built as the parts work", () => {
    expect(everyMix).toHaveLength(32);
    for (const ticked of everyMix) expect(judge(ticked).problems).toEqual([]);
  });

  it("fails on a value of a ticked area that is the base alone's, not the whole restore's (R2)", () => {
    const { problems } = judge(["tabs"], { "#tab": { "padding-top": "3px" } });
    expect(problems).toEqual([expect.stringMatching(/^R2: .*#tab padding-top: 4px \/ 3px/)]);
  });

  it("fails on a value of an area not ticked that is the whole restore's, not the base alone's (R3)", () => {
    const { problems } = judge(["tabs"], { "#urlbar-container": { "padding-top": "4px" } });
    expect(problems).toEqual([
      expect.stringMatching(/^R3: .*#urlbar-container padding-top: 3px \/ 4px/),
    ]);
  });

  describe("excuses layout in a ticked area", () => {
    const narrower = { "#tab": { width: "90px" } };

    it("where all parts joined are the whole restore and the rules are held to their areas, listing it", () => {
      const { problems, report } = judge(["tabs"], narrower);
      expect(problems).toEqual([]);
      expect(report.layout).toEqual({
        elements: 1,
        excused: true,
        cells: ["#tab width: 100px / 90px"],
      });
    });

    it("not where all parts joined differ from the whole restore", () => {
      const gate = { ...holds, allJoinedHolds: false };
      expect(judge(["tabs"], narrower, gate).problems).toEqual([
        expect.stringMatching(/^R2: layout .* not excused, since all parts joined .*#tab width/),
      ]);
    });

    it("not where a part's rules reach another area", () => {
      const gate = { ...holds, containmentHolds: false };
      expect(judge(["tabs"], narrower, gate).problems).toEqual([
        expect.stringMatching(/^R2: layout .* not excused, since the rules of a part .*#tab width/),
      ]);
    });

    it(`not on more than ${EXCUSED_ELEMENTS} elements`, () => {
      const tabs = (count: number) =>
        Object.fromEntries(
          Array.from({ length: count }, (_, index) => [
            `#tab-${index}`,
            { area: "tabs" as const, parent: "#TabsToolbar" },
          ]),
        );
      const narrowed = (count: number) =>
        Object.fromEntries(Object.keys(tabs(count)).map((key) => [key, { width: "90px" }]));
      const at = (count: number) => {
        const extended = {
          ...state,
          whole: partsWindow("whole", {}, tabs(count)),
          joined: partsWindow({ ticked: AREA_IDS }, {}, tabs(count)),
          target: partsWindow("target", {}, tabs(count)),
          colours: partsWindow({ ticked: [] }, {}, tabs(count)),
        };
        const capture = partsWindow({ ticked: ["tabs"] }, narrowed(count), tabs(count));
        return assessCombination(extended, ["tabs"], capture, holds).problems;
      };
      expect(at(EXCUSED_ELEMENTS)).toEqual([]);
      expect(at(EXCUSED_ELEMENTS + 1)).toEqual([
        expect.stringMatching(new RegExp(`more elements than ${EXCUSED_ELEMENTS} \\(17\\)`)),
      ]);
    });
  });

  it("leaves layout in an area not ticked unjudged, and counts it", () => {
    const { problems, report } = judge(["tabs"], { "#sidebar-box": { width: "90px" } });
    expect(problems).toEqual([]);
    expect(report.inUnticked.layout).toBe(1);
  });

  describe("exempts an inherited value in an area not ticked", () => {
    it("where it is its parent's and that passed, through more than one generation", () => {
      // The tab strip's colour reaches the menu of a tab and its item.
      const { problems, report } = judge(["tabs"]);
      expect(problems).toEqual([]);
      expect(report.inUnticked.exempt).toBe(2);
    });

    it("not where the parent's value failed", () => {
      const red = { color: "red" };
      const leaked = { "#tab": red, "#tab-menu": red, "#tab-menu-item": red };
      const { problems, report } = judge(["urlbar"], leaked);
      expect(problems).toEqual([
        expect.stringMatching(
          /^R3: .*\(3\): #tab color: black \/ red; #tab-menu color.*#tab-menu-item/,
        ),
      ]);
      expect(report.inUnticked.exempt).toBe(0);
    });

    it("not for a property that is not inherited", () => {
      const capture = partsWindow({ ticked: ["tabs"] }, {}, {}, { inherited: [] });
      const { problems } = assessCombination(state, ["tabs"], capture, holds);
      expect(problems).toEqual([expect.stringMatching(/^R3: .*#tab-menu color/)]);
    });
  });

  describe("checks the elements (R4)", () => {
    it("fails on another window size", () => {
      const capture = partsWindow({ ticked: ["tabs"] }, {}, {}, { width: 1000 });
      expect(assessCombination(state, ["tabs"], capture, holds).problems).toEqual([
        expect.stringMatching(/^R4: the window is 1000 by 800; the whole restore's is 1280 by 800/),
      ]);
    });

    it("fails on an element of a ticked area missing", () => {
      // The elements after it inherit from earlier ones, so their parents stay.
      const capture = partsWindow({ ticked: ["menus"] });
      const without = {
        ...capture,
        elements: capture.elements.filter((element) => element.key !== "#tab-menu-item"),
      };
      expect(assessCombination(state, ["menus"], without, holds).problems).toEqual([
        expect.stringMatching(
          /^R4: the elements of the ticked areas .*missing 1 \(#tab-menu-item\)/,
        ),
      ]);
    });

    it("fails on an element added to an area not ticked", () => {
      const extra = { "#more": { area: "sidebar" as const, parent: "#sidebar-box" } };
      expect(judge(["tabs"], {}, holds, extra).problems).toEqual([
        expect.stringMatching(/^R4: the elements of the unticked areas .*more 1 \(#more\)/),
      ]);
    });

    it("fails on an element in no area that a part changes, and only counts one it leaves alone", () => {
      expect(judge(["tabs"]).report.unlabelledUnchanged).toBe(1);
      const { problems } = judge(["tabs"], { "#closed-menu": { "padding-top": "4px" } });
      expect(problems).toContainEqual(
        expect.stringMatching(/^R4: elements that differ .* in no area: 1 \(#closed-menu\)/),
      );
    });

    it("fails where other properties were recorded", () => {
      const capture = partsWindow(
        { ticked: ["tabs"] },
        {},
        {},
        {
          properties: ["background-color", "border-radius", "color", "padding-top", AREA_PROPERTY],
        },
      );
      expect(assessCombination(state, ["tabs"], capture, holds).problems).toContainEqual(
        expect.stringMatching(/^R4: the combination recorded other properties/),
      );
    });

    it("fails where the base alone or the target recorded other properties, which a comparison passes over", () => {
      const without = (name: string) => ({
        properties: PROPERTIES.filter((recorded) => recorded !== name),
      });
      const colours = partsWindow({ ticked: [] }, {}, {}, without("padding-top"));
      const target = partsWindow("target", {}, {}, without("color"));
      const capture = partsWindow(
        { ticked: ["tabs"] },
        { "#urlbar-container": { "padding-top": "4px" } },
      );
      const { problems } = assessCombination(
        { ...state, colours, target },
        ["tabs"],
        capture,
        holds,
      );
      expect(problems).toContainEqual(
        expect.stringMatching(/^R4: the base alone recorded other properties/),
      );
      expect(problems).toContainEqual(
        expect.stringMatching(/^R4: the target recorded other properties/),
      );
    });
  });

  it("refuses to judge areas without all parts joined, which give the whole restore's elements their areas", () => {
    const { joined: _, ...withoutJoined } = state;
    expect(() =>
      assessCombination(withoutJoined, ["tabs"], partsWindow({ ticked: ["tabs"] }), holds),
    ).toThrow(/all parts joined/);
    expect(
      assessCombination(withoutJoined, [], partsWindow({ ticked: [] }), holds).problems,
    ).toEqual([]);
  });
});

describe("partsOwn", () => {
  it("counts what each area's part changes over the base alone, with the properties it changes most", () => {
    const { problems, report } = partsOwn([state]);
    expect(problems).toEqual([]);
    expect(report.owned.tabs).toEqual({
      cells: 4,
      top: [
        { name: "color", cells: 2 },
        { name: "padding-top", cells: 2 },
      ],
    });
    expect(report.owned.sidebar).toEqual({ cells: 1, top: [{ name: "padding-top", cells: 1 }] });
  });

  it("fails where an area's part changes nothing the base alone does not, in any state (R6)", () => {
    const whole = partsWindow("whole", { "#sidebar-box": { "padding-top": "3px" } });
    expect(partsOwn([{ ...state, whole }]).problems).toEqual([
      expect.stringMatching(/^R6: the sidebar part changes nothing/),
    ]);
    expect(partsOwn([{ ...state, whole }, state]).problems).toEqual([]);
  });

  it("leaves out layout, which a ticked area may be excused, both from what a part changes and from its properties", () => {
    const whole = partsWindow("whole", { "#sidebar-box": { "padding-top": "3px", width: "90px" } });
    const { problems, report } = partsOwn([{ ...state, whole }]);
    expect(problems).toEqual([expect.stringMatching(/^R6: the sidebar part changes nothing/)]);
    expect(report.owned.sidebar).toEqual({ cells: 0, top: [] });
  });

  it("fails where a state's captures recorded other properties", () => {
    const colours = partsWindow(
      { ticked: [] },
      {},
      {},
      {
        properties: PROPERTIES.filter((name) => name !== "padding-top"),
      },
    );
    expect(partsOwn([{ ...state, colours }]).problems).toContainEqual(
      expect.stringMatching(/^R4: the base alone recorded other properties/),
    );
  });
});

describe("coloursShare", () => {
  it("gives the share of the whole restore's changes that the base alone brings, colours and shapes apart", () => {
    // Eight elements in areas: the base brings `background-color` and
    // `border-radius` on each; the tab strip's `color` reaches four of them
    // only with the tabs' part, and `padding-top` only with each area's.
    expect(coloursShare(state)).toEqual({
      all: Math.round((1000 * 16) / 28) / 10,
      colour: Math.round((1000 * 8) / 12) / 10,
      shape: 50,
    });
  });

  it("refuses a state where the whole restore changes no colour", () => {
    const target = partsWindow("target", {
      ...Object.fromEntries(
        ["#main-window", "#nav-bar", "#urlbar-container", "#sidebar-box"].map((key) => [
          key,
          { "background-color": "grey" },
        ]),
      ),
      ...Object.fromEntries(
        ["#TabsToolbar", "#tab", "#tab-menu", "#tab-menu-item"].map((key) => [
          key,
          { "background-color": "grey", color: "red" },
        ]),
      ),
    });
    expect(() => coloursShare({ ...state, target })).toThrow(/no colour/);
  });

  it("refuses a state whose captures recorded other properties", () => {
    const colours = partsWindow(
      { ticked: [] },
      {},
      {},
      {
        properties: PROPERTIES.filter((name) => name !== "color"),
      },
    );
    expect(() => coloursShare({ ...state, colours })).toThrow(
      /base alone recorded other properties/,
    );
  });
});

/** The token of every element in an area set to `value`. */
function tokensOf(value: string): Record<string, Record<string, string>> {
  return Object.fromEntries(
    [
      "#main-window",
      "#nav-bar",
      "#TabsToolbar",
      "#tab",
      "#tab-menu",
      "#tab-menu-item",
      "#urlbar-container",
      "#sidebar-box",
    ].map((key) => [key, { "--tab-bg": value }]),
  );
}
