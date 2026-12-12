import { describe, expect, it } from "vitest";
import type { Known } from "../../src/compare/across.ts";
import {
  ADDED_PROPERTIES,
  checkRenames,
  KNOWN,
  MAY_PAIR,
  PROPERTY_CHANGES,
  renameDeclarations,
  staleRenames,
  VALUE_RENAMES,
  WRAPPED,
} from "../../src/verify/renames.ts";

const RENAME = {
  name: "position-visibility",
  reference: "anchors-visible",
  target: "anchor-visible",
  versions: ["162.0"],
  reason: "test",
  evidence: "test",
};

describe("the known changes", () => {
  it("name the keyword rename of 162.0 to 164.0a1, no property change, the search-mode header, and 164.0a1's new properties", () => {
    expect(
      VALUE_RENAMES.map(({ name, reference, target, versions }) => ({
        name,
        reference,
        target,
        versions,
      })),
    ).toEqual([
      {
        name: "position-visibility",
        reference: "anchors-visible",
        target: "anchor-visible",
        versions: ["162.0", "163.0", "164.0a1"],
      },
    ]);
    expect(PROPERTY_CHANGES).toEqual([]);
    expect(MAY_PAIR.map((row) => row.key)).toEqual([
      "#searchmode-switcher-panel-list-urlbar/div:1",
    ]);
    expect(KNOWN).toEqual({
      values: VALUE_RENAMES,
      properties: PROPERTY_CHANGES,
      mayPair: MAY_PAIR,
      wrapped: WRAPPED,
      added: ADDED_PROPERTIES,
    });
    expect(WRAPPED.map(({ reference, target, versions }) => [reference, target, versions])).toEqual(
      [["image", "box", ["163.0", "164.0a1"]]],
    );
    // Each only where nothing sets it; the corners are drawn round, as before.
    expect(
      Object.fromEntries(
        ADDED_PROPERTIES.map(({ name, value, versions }) => [name, [value, versions]]),
      ),
    ).toEqual({
      ...Object.fromEntries(
        [
          "bottom-left",
          "bottom-right",
          "end-end",
          "end-start",
          "start-end",
          "start-start",
          "top-left",
          "top-right",
        ].map((corner) => [`corner-${corner}-shape`, ["superellipse(1)", ["164.0a1"]]]),
      ),
      "line-clamp": ["none", ["164.0a1"]],
      "link-parameters": ["none", ["164.0a1"]],
      "margin-trim": ["none", ["164.0a1"]],
      "text-autospace-size": ["0.125", ["164.0a1"]],
    });
  });
});

describe("checkRenames", () => {
  // What 161.0 and 162.0 make of the two spellings on Linux (tested 2026-12-09).
  const oldIn161 = { declared: "anchors-visible", computed: "anchors-visible" };
  const newIn161 = { declared: "", computed: "anchors-visible" };
  const oldIn162 = { declared: "anchor-visible", computed: "anchor-visible" };
  const newIn162 = { declared: "anchor-visible", computed: "anchor-visible" };
  const reference = [oldIn161, newIn161];
  const target = [oldIn162, newIn162];

  it("asks each build for the old spelling and then the new one", () => {
    expect(renameDeclarations([RENAME])).toEqual([
      { name: "position-visibility", value: "anchors-visible" },
      { name: "position-visibility", value: "anchor-visible" },
    ]);
  });

  it("accepts a rename that the target reads the old spelling as", () => {
    expect(checkRenames([RENAME], reference, target)).toEqual([]);
  });

  it("fails a row whose new spelling the target does not compute", () => {
    const wrong = { ...RENAME, target: "anchor-visibile" };
    const readings = [oldIn162, { declared: "", computed: "anchor-visible" }];
    expect(checkRenames([wrong], reference, readings)).toEqual([
      expect.stringContaining("position-visibility"),
    ]);
  });

  it("fails a row whose old spelling the target no longer reads as the new one", () => {
    // Dropped, not renamed: the declaration is lost, and the computed value
    // is the initial one, which happens to be the new spelling.
    const dropped = [{ declared: "", computed: "anchor-visible" }, newIn162];
    expect(checkRenames([RENAME], reference, dropped)).toHaveLength(1);
  });

  it("fails a row whose old spelling the reference build does not compute", () => {
    const unknown = [{ declared: "", computed: "always" }, newIn161];
    expect(checkRenames([RENAME], unknown, target)).toHaveLength(1);
  });

  it("fails when a build gave another number of answers than it was asked", () => {
    expect(checkRenames([RENAME], reference, target.slice(1))).toHaveLength(1);
  });
});

describe("staleRenames", () => {
  const mayPair = {
    key: "#a/div:1",
    reference: "div[x]",
    target: "div[y]",
    versions: ["162.0"],
    reason: "test",
    evidence: "test",
  };
  const known: Known = {
    values: [RENAME],
    properties: [],
    mayPair: [mayPair],
    wrapped: [],
    added: [],
  };
  const nothing = { values: [], properties: [], mayPair: [], movedUrls: [] };

  it("names every row of the run's version that no comparison of the run used", () => {
    const problems = staleRenames(known, "162.0", [nothing, { ...nothing, values: [RENAME] }]);
    expect(problems).toEqual([expect.stringContaining("#a/div:1")]);
  });

  it("names a wrapped row that keyed no element and left nothing out", () => {
    const wrapped = {
      reference: "image",
      target: "box",
      parents: ["toolbarbutton"],
      kindProperties: [],
      versions: ["162.0"],
      reason: "test",
      evidence: "test",
    };
    const withWrapped = { ...known, mayPair: [], wrapped: [wrapped] };
    expect(staleRenames(withWrapped, "162.0", [{ ...nothing, values: [RENAME] }])).toEqual([
      "The box that wraps an image under toolbarbutton keyed no element.",
    ]);
    expect(
      staleRenames(withWrapped, "162.0", [{ ...nothing, values: [RENAME], wrapped: [wrapped] }]),
    ).toEqual([]);
  });

  it("names a property only the target computes that was not left out", () => {
    const added = {
      name: "margin-trim",
      value: "none",
      versions: ["162.0"],
      reason: "test",
      evidence: "test",
    };
    const withAdded = { ...known, mayPair: [], added: [added] };
    expect(staleRenames(withAdded, "162.0", [{ ...nothing, values: [RENAME] }])).toEqual([
      "margin-trim, which only the target computes, was not left out: the target does not record it, or an element has another value than none.",
    ]);
    expect(
      staleRenames(withAdded, "162.0", [{ ...nothing, values: [RENAME], added: [added] }]),
    ).toEqual([]);
  });

  it("finds nothing stale when every row was used", () => {
    const used = [
      { ...nothing, values: [RENAME] },
      { ...nothing, mayPair: [mayPair], wrapped: [] },
    ];
    expect(staleRenames(known, "162.0", used)).toEqual([]);
  });

  it("leaves rows of other versions alone", () => {
    expect(staleRenames(known, "163.0", [nothing])).toEqual([]);
  });
});
