import { describe, expect, it } from "vitest";
import {
  compareCaptures,
  countElements,
  isEmpty,
  ownDifferences,
  unpairedAcrossBuilds,
  withoutOwn,
} from "../../src/compare/compare.ts";
import { makeCapture } from "../helpers/capture.ts";

describe("compareCaptures", () => {
  const tab = { style: { color: "red", height: "36px" } };

  it("finds nothing between equal captures", () => {
    const comparison = compareCaptures(makeCapture({ "#tab": tab }), makeCapture({ "#tab": tab }));
    expect(isEmpty(comparison)).toBe(true);
  });

  it("reports each differing property with both values", () => {
    const comparison = compareCaptures(
      makeCapture({ "#tab": tab, "#bar": tab }),
      makeCapture({ "#tab": { style: { color: "red", height: "32px" } }, "#bar": tab }),
    );
    expect(comparison.differences).toEqual([{ key: "#tab", name: "height", a: "36px", b: "32px" }]);
    expect(isEmpty(comparison)).toBe(false);
  });

  it("reports each number of a moved or resized box under its box name", () => {
    const comparison = compareCaptures(
      makeCapture({ "#tab": { ...tab, box: [2, 4, 221, 36] } }),
      makeCapture({ "#tab": { ...tab, box: [2, 6, 221, 32] } }),
    );
    expect(comparison.differences).toEqual([
      { key: "#tab", name: "box.y", a: "4", b: "6" },
      { key: "#tab", name: "box.height", a: "36", b: "32" },
    ]);
  });

  it("lists elements that only one capture contains", () => {
    const comparison = compareCaptures(
      makeCapture({ "#tab": tab, "#gone": tab }),
      makeCapture({ "#tab": tab, "#new": tab }),
    );
    expect(comparison.elementsOnlyInA).toEqual(["#gone"]);
    expect(comparison.elementsOnlyInB).toEqual(["#new"]);
    expect(comparison.differences).toEqual([]);
    expect(isEmpty(comparison)).toBe(false);
  });

  it("matches properties by name and lists those only one capture recorded", () => {
    const older = makeCapture({ "#tab": tab }, { properties: ["color", "height"] });
    const newer = makeCapture(
      { "#tab": { style: { "anchor-scope": "none", color: "red", height: "36px" } } },
      { properties: ["anchor-scope", "color", "height"] },
    );
    const comparison = compareCaptures(older, newer);
    expect(comparison.differences).toEqual([]);
    expect(comparison.propertiesOnlyInA).toEqual([]);
    expect(comparison.propertiesOnlyInB).toEqual(["anchor-scope"]);
    expect(compareCaptures(newer, older).propertiesOnlyInA).toEqual(["anchor-scope"]);
    expect(isEmpty(comparison)).toBe(false);
  });

  it("compares a pseudo-element's properties, and no box, since it has none", () => {
    const comparison = compareCaptures(
      makeCapture({
        "#tab": tab,
        "#tab::before": { parent: "#tab", style: { color: "red", height: "auto" } },
      }),
      makeCapture({
        "#tab": tab,
        "#tab::before": { parent: "#tab", style: { color: "red", height: "2px" } },
        "#tab::after": { parent: "#tab", style: tab.style },
      }),
    );
    expect(comparison.differences).toEqual([
      { key: "#tab::before", name: "height", a: "auto", b: "2px" },
    ]);
    expect(comparison.elementsOnlyInB).toEqual(["#tab::after"]);
  });

  it("matches elements by key, whatever their order", () => {
    const comparison = compareCaptures(
      makeCapture({ "#tab": tab, "#bar": { style: { color: "blue", height: "1px" } } }),
      makeCapture({ "#bar": { style: { color: "blue", height: "1px" } }, "#tab": tab }),
    );
    expect(isEmpty(comparison)).toBe(true);
  });
});

describe("ownDifferences", () => {
  const spec = { inherited: ["color"] };
  const tree = (rootColor: string, childColor: string, radius: string) =>
    makeCapture(
      {
        "#root": { style: { color: rootColor, "border-radius": radius } },
        "#child": { parent: "#root", style: { color: childColor, "border-radius": radius } },
        "#grandchild": { parent: "#child", style: { color: childColor, "border-radius": "0px" } },
      },
      spec,
    );

  it("counts an inherited change once, at the element that introduces it", () => {
    const a = tree("black", "black", "0px");
    const comparison = compareCaptures(a, tree("purple", "purple", "0px"));
    expect(countElements(comparison.differences)).toBe(3);
    expect(ownDifferences(comparison, a)).toEqual([
      { key: "#root", name: "color", a: "black", b: "purple" },
    ]);
  });

  it("keeps a change that differs from the parent's", () => {
    const a = tree("black", "black", "0px");
    const own = ownDifferences(compareCaptures(a, tree("purple", "green", "0px")), a);
    expect(own.map((d) => d.key)).toEqual(["#root", "#child"]);
  });

  it("leaves out colours that change exactly as the element's text colour does", () => {
    const element = (color: string, border: string, background: string) =>
      makeCapture(
        {
          "#tab": { style: { color, "border-top-color": border, "background-color": background } },
        },
        spec,
      );
    const a = element("black", "black", "white");
    const own = ownDifferences(compareCaptures(a, element("purple", "purple", "grey")), a);
    expect(own.map((d) => d.name)).toEqual(["background-color", "color"]);
  });

  it("counts a change that a pseudo-element inherits from its element at the element", () => {
    const tab = (color: string) =>
      makeCapture(
        {
          "#tab": { style: { color } },
          "#tab::before": { parent: "#tab", style: { color } },
        },
        spec,
      );
    const a = tab("black");
    expect(ownDifferences(compareCaptures(a, tab("purple")), a)).toEqual([
      { key: "#tab", name: "color", a: "black", b: "purple" },
    ]);
  });

  it("keeps equal changes in a property that is not inherited", () => {
    const a = tree("black", "black", "8px");
    const own = ownDifferences(compareCaptures(a, tree("black", "black", "24px")), a);
    expect(own.map((d) => d.key)).toEqual(["#root", "#child"]);
  });
});

describe("unpairedAcrossBuilds", () => {
  /** A capture of the given keys, each with the hint given or that of an element without telling attributes. */
  const elements = (hints: Record<string, string | undefined>) =>
    makeCapture(Object.fromEntries(Object.keys(hints).map((key) => [key, {}])), {
      hints: Object.fromEntries(
        Object.entries(hints).flatMap(([key, hint]) => (hint ? [[key, hint]] : [])),
      ),
    });
  const toolbar = (...l10nIds: string[]) =>
    elements(
      Object.fromEntries(
        l10nIds.map((l10n, index) => [
          `#nav-bar/toolbarbutton:${index + 1}`,
          `toolbarbutton[data-l10n-id=${l10n}]`,
        ]),
      ),
    );

  it("finds nothing between equal captures", () => {
    expect(unpairedAcrossBuilds(toolbar("back", "forward"), toolbar("back", "forward"))).toEqual({
      keys: new Set(),
      groups: [],
      retagged: [],
    });
  });

  it("unpairs the siblings after one inserted before them, and only those", () => {
    const unpaired = unpairedAcrossBuilds(
      toolbar("back", "forward", "reload"),
      toolbar("back", "home", "forward", "reload"),
    );
    expect(unpaired.keys).toEqual(
      new Set(["#nav-bar/toolbarbutton:2", "#nav-bar/toolbarbutton:3"]),
    );
    expect(unpaired.groups).toEqual([
      { parent: "#nav-bar", tag: "toolbarbutton", countA: 3, countB: 4 },
    ]);
  });

  it("unpairs whatever is inside a shifted element, also in its shadow tree and its pseudo-elements", () => {
    const boxes = (...names: string[]) =>
      elements(
        Object.fromEntries(
          names.flatMap((name, index) => {
            const key = `#box/hbox:${index + 1}`;
            return [
              [key, `hbox[anonid=${name}]`],
              [`${key}/label:1`, undefined],
              [`${key}>>/slot:1`, undefined],
              [`${key}>>#inner`, undefined],
              [`${key}::before`, undefined],
              [`${key}/label:1::after`, undefined],
            ];
          }),
        ),
      );
    const unpaired = unpairedAcrossBuilds(boxes("first", "last"), boxes("first", "new", "last"));
    expect(unpaired.keys).toEqual(
      new Set([
        "#box/hbox:2",
        "#box/hbox:2/label:1",
        "#box/hbox:2>>/slot:1",
        "#box/hbox:2>>#inner",
        "#box/hbox:2::before",
        "#box/hbox:2/label:1::after",
      ]),
    );
  });

  it("unpairs a grown group whole, with what is inside it, when no hint places the insertion", () => {
    const list = (count: number) =>
      elements(
        Object.fromEntries(
          Array.from({ length: count }, (_, index) => [
            [`#list/richlistitem:${index + 1}`, undefined],
            [`#list/richlistitem:${index + 1}/label:1`, undefined],
          ]).flat(),
        ),
      );
    const unpaired = unpairedAcrossBuilds(list(2), list(3));
    expect(unpaired.keys).toEqual(
      new Set([
        "#list/richlistitem:1",
        "#list/richlistitem:1/label:1",
        "#list/richlistitem:2",
        "#list/richlistitem:2/label:1",
      ]),
    );
    expect(unpaired.groups).toEqual([
      { parent: "#list", tag: "richlistitem", countA: 2, countB: 3 },
    ]);
  });

  it("unpairs from the first of a run of alike hints that the insertion may have entered", () => {
    const unpaired = unpairedAcrossBuilds(
      toolbar("back", "spacer", "spacer", "reload"),
      toolbar("back", "spacer", "spacer", "spacer", "reload"),
    );
    expect(unpaired.keys).toEqual(
      new Set(["#nav-bar/toolbarbutton:2", "#nav-bar/toolbarbutton:3", "#nav-bar/toolbarbutton:4"]),
    );
  });

  it("keeps the pairs of a group that only grew at its end", () => {
    const unpaired = unpairedAcrossBuilds(
      toolbar("back", "forward"),
      toolbar("back", "forward", "reload"),
    );
    expect(unpaired.keys).toEqual(new Set());
    expect(unpaired.groups).toHaveLength(1);
  });

  it("counts a sibling keyed by its id among the positions of its group", () => {
    const unpaired = unpairedAcrossBuilds(
      elements({ "#bar/toolbarbutton:1": undefined, "#bar/toolbarbutton:2": undefined }),
      elements({
        "#home": "toolbarbutton",
        "#bar/toolbarbutton:2": undefined,
        "#bar/toolbarbutton:3": undefined,
      }),
    );
    expect(unpaired.keys).toEqual(new Set(["#bar/toolbarbutton:2"]));
  });

  it("unpairs an element replaced by another in a group of the same size", () => {
    const unpaired = unpairedAcrossBuilds(
      toolbar("back", "forward", "reload"),
      toolbar("back", "home", "reload"),
    );
    expect(unpaired.keys).toEqual(new Set(["#nav-bar/toolbarbutton:2"]));
    expect(unpaired.groups).toEqual([]);
  });

  it("keeps an id's key paired when its tag changes, and lists it as retagged", () => {
    const unpaired = unpairedAcrossBuilds(
      elements({ "#stop-reload": "toolbarbutton", "#urlbar": "hbox" }),
      elements({ "#stop-reload": "hbox", "#urlbar": "hbox[part=field]" }),
    );
    expect(unpaired.keys).toEqual(new Set());
    expect(unpaired.retagged).toEqual(["#stop-reload"]);
  });
});

describe("withoutOwn", () => {
  const tab = { color: "red", "--tab-height": "36px" };

  it("leaves out Yesterfox's own custom properties, so that they make no difference", () => {
    const labelled = makeCapture(
      {
        ":root": { style: { ...tab, "--yesterfox-area": "window" } },
        "#tab": { parent: ":root", style: { ...tab, "--yesterfox-area": "tabs" } },
      },
      { inherited: ["color", "--tab-height", "--yesterfox-area"] },
    );
    const plain = makeCapture(
      { ":root": { style: tab }, "#tab": { parent: ":root", style: tab } },
      { inherited: ["color", "--tab-height"] },
    );
    expect(isEmpty(compareCaptures(labelled, plain))).toBe(false);
    expect(isEmpty(compareCaptures(withoutOwn(labelled), plain))).toBe(true);
    expect(isEmpty(compareCaptures(plain, withoutOwn(labelled)))).toBe(true);
    expect(withoutOwn(labelled).inherited).toEqual(plain.inherited);
  });

  it("keeps every other property, so that a difference there still shows", () => {
    const a = makeCapture({ "#tab": { style: { ...tab, "--yesterfox-area": "tabs" } } });
    const b = makeCapture({ "#tab": { style: { ...tab, "--tab-height": "32px" } } });
    expect(compareCaptures(withoutOwn(a), b).differences).toEqual([
      { key: "#tab", name: "--tab-height", a: "36px", b: "32px" },
    ]);
    expect(withoutOwn(b)).toBe(b);
  });
});
