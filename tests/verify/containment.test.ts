import { describe, expect, it } from "vitest";
import { assembleHead, joinSelection, partBody } from "../../src/restore/restore.ts";
import {
  assessContainment,
  MARKER_LAYERS,
  type MatchedRules,
} from "../../src/verify/containment.ts";
import { partsWindow } from "../helpers/parts.ts";

// The lines of each part in a joined sheet, as `joinSelection` gives them.
const ranges = {
  head: [1, 9],
  colours: [10, 19],
  tabs: [20, 29],
  window: [30, 39],
  menus: [40, 49],
} as const;
const capture = partsWindow({ ticked: ["tabs", "window", "menus"] });
const keys = capture.elements.map((element) => element.key);
const matched = (lines: Record<string, number[]>, unread: string[] = []): MatchedRules => ({
  keys,
  lines,
  unread,
});
const contained = {
  "#main-window": [1, 12, 31],
  "#TabsToolbar": [21, 22],
  "#tab": [11, 21],
  "#tab-menu": [41],
};

describe("assessContainment", () => {
  it("passes where each area's rules match only its elements, and the head's and the base's any", () => {
    const { problems, report } = assessContainment(capture, matched(contained), ranges);
    expect(problems).toEqual([]);
    expect(report).toMatchObject({
      elements: keys.length,
      matches: { head: 1, colours: 2, tabs: 3, window: 1, menus: 1 },
      outside: 0,
    });
  });

  it("fails where a rule of one area matches an element of another", () => {
    const leaking = { ...contained, "#nav-bar": [25] };
    const { problems, report } = assessContainment(capture, matched(leaking), ranges);
    expect(problems).toEqual([
      expect.stringMatching(
        /^R7: rules of an area match elements of another \(1\): #nav-bar \(window\) matched by line 25 of tabs/,
      ),
    ]);
    expect(report.outside).toBe(1);
  });

  it("fails where a rule of an area matches an element in no area", () => {
    const { problems } = assessContainment(
      capture,
      matched({ ...contained, "#closed-menu": [45] }),
      ranges,
    );
    expect(problems).toEqual([expect.stringMatching(/#closed-menu \(no area\) .* of menus/)]);
  });

  it("fails where a matched rule lies on no part's line", () => {
    const { problems } = assessContainment(
      capture,
      matched({ ...contained, "#tab": [11, 21, 60] }),
      ranges,
    );
    expect(problems).toEqual([
      expect.stringMatching(/^R7: matched rules lie on no line .*#tab line 60/),
    ]);
  });

  it("fails where no rule of an area matched, which would measure nothing", () => {
    const { problems } = assessContainment(capture, matched({ "#main-window": [1, 12] }), ranges);
    expect(problems).toEqual([expect.stringMatching(/^R7: no rule of an area matched/)]);
  });

  it("fails where the rules of an element could not be read", () => {
    const { problems } = assessContainment(capture, matched(contained, ["#nav-bar"]), ranges);
    expect(problems).toEqual([
      expect.stringMatching(/^R7: the rules of elements could not be read .*#nav-bar/),
    ]);
  });

  it("fails where the elements read are not those captured", () => {
    const fewer = { ...matched(contained), keys: keys.slice(1) };
    expect(assessContainment(capture, fewer, ranges).problems).toEqual([
      expect.stringMatching(/^R7: the elements whose rules were read are not those captured/),
    ]);
  });
});

describe("MARKER_LAYERS", () => {
  it("are the layers that hold the markers of the head and of the parts, and nothing else", () => {
    const head = assembleHead([{ layers: ["low"] }], "");
    const joined = joinSelection(head, { colours: partBody("colours", ":root { --a: 1; }") });
    const layerBlocks = [...joined.text.matchAll(/^@layer ([\w-]+) \{/gm)].map((m) => m[1]);
    expect(new Set(layerBlocks)).toEqual(new Set(["yesterfox-area", ...MARKER_LAYERS]));
    const statement = /^@layer ([^{;]+);$/m.exec(joined.text)?.[1];
    expect(statement?.split(", ").slice(-2)).toEqual([...MARKER_LAYERS]);
  });
});
