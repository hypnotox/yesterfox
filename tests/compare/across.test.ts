import { describe, expect, it } from "vitest";
import { compareAcrossBuilds, type Known, type MovedUrl } from "../../src/compare/across.ts";
import { type ElementSpec, makeCapture } from "../helpers/capture.ts";

const WHY = { reason: "test", evidence: "test" };
const RENAME = {
  name: "position-visibility",
  reference: "anchors-visible",
  target: "anchor-visible",
  versions: ["162.0"],
  ...WHY,
};
const NONE: Known = { values: [], properties: [], mayPair: [], wrapped: [], added: [] };
const NO_MOVES: readonly MovedUrl[] = [];
const PIP_MOVED: MovedUrl = {
  target: "chrome://global/skin/pip.svg",
  reference: "chrome://browser/skin/pip.svg",
};

const reference = (...args: Parameters<typeof makeCapture>) =>
  makeCapture(args[0], { ...args[1], version: "161.0" });
const target = (...args: Parameters<typeof makeCapture>) =>
  makeCapture(args[0], { ...args[1], version: "162.0" });

describe("compareAcrossBuilds", () => {
  it("leaves out a keyword the target spells otherwise, for that property and those two values only", () => {
    const style = (visibility: string, other: string) => ({
      style: { "position-visibility": visibility, "white-space": other },
    });
    const across = compareAcrossBuilds(
      reference({ "#a": style("anchors-visible", "anchors-visible"), "#b": style("always", "x") }),
      target({
        "#a": style("anchor-visible", "anchor-visible"),
        "#b": style("anchor-visible", "x"),
      }),
      { ...NONE, values: [RENAME] },
      NO_MOVES,
    );
    expect(across.comparison.differences).toEqual([
      { key: "#a", name: "white-space", a: "anchors-visible", b: "anchor-visible" },
      { key: "#b", name: "position-visibility", a: "always", b: "anchor-visible" },
    ]);
    expect(across.used.values).toEqual([RENAME]);
  });

  it("applies a known change only on the target versions it names", () => {
    const style = (visibility: string) => ({ style: { "position-visibility": visibility } });
    const across = compareAcrossBuilds(
      reference({ "#a": style("anchors-visible") }),
      makeCapture({ "#a": style("anchor-visible") }, { version: "163.0" }),
      { ...NONE, values: [RENAME] },
      NO_MOVES,
    );
    expect(across.comparison.differences).toHaveLength(1);
    expect(across.used.values).toEqual([]);
  });

  it("leaves out a URL that moved, only for the pairs given", () => {
    const image = (url: string) => ({ style: { "list-style-image": `url("${url}")` } });
    const across = compareAcrossBuilds(
      reference({
        "#moved": image("chrome://browser/skin/pip.svg"),
        "#other": image("chrome://browser/skin/back.svg"),
      }),
      target({
        "#moved": image("chrome://global/skin/pip.svg"),
        "#other": image("chrome://global/skin/back.svg"),
      }),
      NONE,
      [PIP_MOVED],
    );
    expect(across.comparison.differences.map((d) => d.key)).toEqual(["#other"]);
    expect(across.used.movedUrls).toEqual([PIP_MOVED]);
  });

  it("keeps a value that differs besides a URL that moved", () => {
    const image = (value: string) => ({ style: { "background-image": value } });
    const across = compareAcrossBuilds(
      reference({ "#a": image('url("chrome://browser/skin/pip.svg"), none') }),
      target({ "#a": image('url("chrome://global/skin/pip.svg"), url("x")') }),
      NONE,
      [PIP_MOVED],
    );
    expect(across.comparison.differences).toHaveLength(1);
    expect(across.used.movedUrls).toEqual([]);
  });

  it("refuses a target URL given as moved from two places", () => {
    expect(() =>
      compareAcrossBuilds(reference({}), target({}), NONE, [
        PIP_MOVED,
        { ...PIP_MOVED, reference: "chrome://browser/skin/other.svg" },
      ]),
    ).toThrow(PIP_MOVED.target);
  });

  it("puts a key that may name different elements in both only-lists, and compares nothing on it", () => {
    const links = (...hrefs: string[]) =>
      Object.fromEntries(
        hrefs.map((_, index) => [`#head/link:${index + 1}`, { style: { a: "1" } }]),
      );
    const hints = (...hrefs: string[]) =>
      Object.fromEntries(
        hrefs.map((href, index) => [`#head/link:${index + 1}`, `link[href=${href}]`]),
      );
    const across = compareAcrossBuilds(
      reference({ ...links("x", "y"), "#only-161": {} }, { hints: hints("x", "y") }),
      target(
        { ...links("x", "new", "y"), "#head/link:2": { style: { a: "2" } } },
        { hints: hints("x", "new", "y") },
      ),
      NONE,
      NO_MOVES,
    );
    expect(across.comparison.elementsOnlyInA).toEqual(["#head/link:2", "#only-161"]);
    expect(across.comparison.elementsOnlyInB).toEqual(["#head/link:2", "#head/link:3"]);
    expect(across.comparison.differences).toEqual([]);
    expect(across.unpaired.keys).toEqual(new Set(["#head/link:2"]));
  });

  it("pairs a link whose address holds each build's own version", () => {
    const link = {
      "#panel/a:1": { style: { color: "red" } },
      "#panel/a:1/span:1": { style: { color: "red" } },
    };
    const hints = (version: string) => ({
      "#panel/a:1": `a[href=https://support.mozilla.org/1/firefox/${version}/Linux/en-US/myths]`,
    });
    const across = compareAcrossBuilds(
      reference(link, { hints: hints("161.0") }),
      target({ ...link, "#panel/a:1": { style: { color: "blue" } } }, { hints: hints("162.0") }),
      NONE,
      NO_MOVES,
    );
    expect(across.unpaired.keys).toEqual(new Set());
    expect(across.comparison.differences).toEqual([
      { key: "#panel/a:1", name: "color", a: "red", b: "blue" },
    ]);
  });

  it("pairs a key whose hints are a known pair, with what is inside it", () => {
    const KEY = "#searchmode-switcher-panel-list-urlbar/div:1";
    const mayPair = {
      key: KEY,
      reference: "div[data-l10n-id=urlbar-searchmode-popup-one-off-header]",
      target: "div[data-l10n-id=urlbar-searchmode-popup-header]",
      versions: ["162.0"],
      ...WHY,
    };
    const header = (color: string) => ({
      [KEY]: { style: { color } },
      [`${KEY}/span:1`]: { style: { color } },
    });
    const compare = (targetHint: string) =>
      compareAcrossBuilds(
        reference(header("red"), { hints: { [KEY]: mayPair.reference } }),
        target(header("blue"), { hints: { [KEY]: targetHint } }),
        { ...NONE, mayPair: [mayPair], wrapped: [] },
        NO_MOVES,
      );

    const known = compare(mayPair.target);
    expect(known.unpaired.keys).toEqual(new Set());
    expect(known.comparison.differences.map((d) => d.key)).toEqual([KEY, `${KEY}/span:1`]);
    expect(known.used.mayPair).toEqual([mayPair]);

    const other = compare("div[data-l10n-id=something-else]");
    expect(other.unpaired.keys).toEqual(new Set([KEY, `${KEY}/span:1`]));
    expect(other.comparison.differences).toEqual([]);
    expect(other.used.mayPair).toEqual([]);
  });

  it("returns the properties only one build records", () => {
    const across = compareAcrossBuilds(
      reference({ "#a": { style: { color: "red", "old-thing": "1" } } }),
      target({ "#a": { style: { color: "red", "new-thing": "2" } } }),
      NONE,
      NO_MOVES,
    );
    expect(across.comparison.propertiesOnlyInA).toEqual(["old-thing"]);
    expect(across.comparison.propertiesOnlyInB).toEqual(["new-thing"]);
  });

  it("compares a property the target names otherwise under the reference build's name", () => {
    const change = { reference: "old-thing", target: "new-thing", versions: ["162.0"], ...WHY };
    const across = compareAcrossBuilds(
      reference({ "#a": { style: { "old-thing": "1" } } }),
      target({ "#a": { style: { "new-thing": "2" } } }),
      { ...NONE, properties: [change] },
      NO_MOVES,
    );
    expect(across.comparison.propertiesOnlyInA).toEqual([]);
    expect(across.comparison.propertiesOnlyInB).toEqual([]);
    expect(across.comparison.differences).toEqual([
      { key: "#a", name: "old-thing", a: "1", b: "2" },
    ]);
    expect(across.used.properties).toEqual([change]);
  });

  it("does not rename a property that both builds record", () => {
    const change = { reference: "old-thing", target: "new-thing", versions: ["162.0"], ...WHY };
    const both = { "old-thing": "1", "new-thing": "2" };
    const across = compareAcrossBuilds(
      reference({ "#a": { style: both } }),
      target({ "#a": { style: both } }),
      { ...NONE, properties: [change] },
      NO_MOVES,
    );
    expect(across.comparison.differences).toEqual([]);
    expect(across.used.properties).toEqual([]);
  });

  describe("a property only the target computes", () => {
    const SHAPE = {
      name: "corner-top-left-shape",
      value: "superellipse(1)",
      versions: ["162.0"],
      ...WHY,
    };
    const CLAMP = {
      name: "line-clamp",
      value: "none",
      carries: { name: "-webkit-line-clamp", suffix: " -webkit-legacy" },
      versions: ["162.0"],
      ...WHY,
    };
    // As in the real captures, neither build records -webkit-line-clamp.
    const old = (): ElementSpec => ({ style: { color: "red" } });
    const now = (shape: string, line = "none") => ({
      style: { color: "red", "corner-top-left-shape": shape, "line-clamp": line },
    });
    const across = (
      b: Parameters<typeof makeCapture>[0],
      known: Known,
      a = { "#a": old(), "#b": old() },
    ) => compareAcrossBuilds(reference(a), target(b), known, NO_MOVES);
    const both = { ...NONE, added: [SHAPE, CLAMP] };

    it("is left out where every element has its row's value, none, or what it carries", () => {
      // #c was never styled: it computes nothing at all.
      const found = across(
        {
          "#a": now("superellipse(1)"),
          "#b": now("superellipse(1)", "2 -webkit-legacy"),
          "#c": now("", ""),
        },
        both,
      );
      expect(found.comparison.propertiesOnlyInB).toEqual([]);
      expect(found.used.added).toEqual([SHAPE, CLAMP]);
    });

    it("stays listed where an element has another value, or without a row", () => {
      const shaped = across({ "#a": now("bevel"), "#b": now("superellipse(1)") }, both);
      expect(shaped.comparison.propertiesOnlyInB).toEqual(["corner-top-left-shape"]);
      expect(shaped.used.added).toEqual([CLAMP]);
      // A clamp of its own, not the legacy property's.
      const clamped = across(
        { "#a": now("superellipse(1)", "3"), "#b": now("superellipse(1)") },
        both,
      );
      expect(clamped.comparison.propertiesOnlyInB).toEqual(["line-clamp"]);
      // What it carries is compared where the reference build records it.
      const recorded = across(
        { "#a": now("superellipse(1)", "2 -webkit-legacy"), "#b": now("superellipse(1)") },
        both,
        { "#a": { style: { color: "red", "-webkit-line-clamp": "2" } }, "#b": old() },
      );
      expect(recorded.comparison.propertiesOnlyInB).toEqual(["line-clamp"]);
      const none = across({ "#a": now("superellipse(1)"), "#b": now("superellipse(1)") }, NONE);
      expect(none.comparison.propertiesOnlyInB).toEqual(["corner-top-left-shape", "line-clamp"]);
      const otherVersion = across(
        { "#a": now("superellipse(1)"), "#b": now("superellipse(1)", "2") },
        { ...NONE, added: [{ ...SHAPE, versions: ["163.0"] }] },
      );
      expect(otherVersion.comparison.propertiesOnlyInB).toContain("corner-top-left-shape");
    });
  });
});
