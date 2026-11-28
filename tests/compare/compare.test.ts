import { describe, expect, it } from "vitest";
import {
  compareCaptures,
  countElements,
  isEmpty,
  ownDifferences,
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

  it("keeps equal changes in a property that is not inherited", () => {
    const a = tree("black", "black", "8px");
    const own = ownDifferences(compareCaptures(a, tree("black", "black", "24px")), a);
    expect(own.map((d) => d.key)).toEqual(["#root", "#child"]);
  });
});
