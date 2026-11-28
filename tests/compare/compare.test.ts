import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/snapshot.ts";
import { compareCaptures, isEmpty } from "../../src/compare/compare.ts";

type Rect = [number, number, number, number];
type Elements = Record<string, { rect?: Rect; style: Record<string, string> }>;

/** Builds a capture from readable element descriptions. */
function capture(elements: Elements, properties = ["color", "height"]): Capture {
  const values: string[] = [];
  const intern = (value: string) => {
    if (!values.includes(value)) values.push(value);
    return values.indexOf(value);
  };
  return {
    firefox: { version: "161.0", buildId: "1", os: "Linux" },
    state: { novaEnabled: false, density: "normal", darkScheme: false, width: 1280, height: 800 },
    properties,
    values,
    elements: Object.entries(elements).map(([key, element]) => ({
      key,
      rect: element.rect ?? [0, 0, 10, 10],
      style: properties.map((name) => intern(element.style[name] ?? "")),
    })),
  };
}

describe("compareCaptures", () => {
  const tab = { style: { color: "red", height: "36px" } };

  it("finds nothing between equal captures", () => {
    const comparison = compareCaptures(capture({ "#tab": tab }), capture({ "#tab": tab }));
    expect(isEmpty(comparison)).toBe(true);
  });

  it("reports each differing property with both values", () => {
    const comparison = compareCaptures(
      capture({ "#tab": tab, "#bar": tab }),
      capture({ "#tab": { style: { color: "red", height: "32px" } }, "#bar": tab }),
    );
    expect(comparison.differences).toEqual([
      { key: "#tab", properties: { height: { a: "36px", b: "32px" } } },
    ]);
    expect(isEmpty(comparison)).toBe(false);
  });

  it("reports a moved or resized box even when no property differs", () => {
    const comparison = compareCaptures(
      capture({ "#tab": { ...tab, rect: [2, 4, 221, 36] } }),
      capture({ "#tab": { ...tab, rect: [2, 6, 221, 32] } }),
    );
    expect(comparison.differences).toEqual([
      { key: "#tab", rect: { a: [2, 4, 221, 36], b: [2, 6, 221, 32] }, properties: {} },
    ]);
  });

  it("lists elements that only one capture contains", () => {
    const comparison = compareCaptures(
      capture({ "#tab": tab, "#gone": tab }),
      capture({ "#tab": tab, "#new": tab }),
    );
    expect(comparison.onlyInA).toEqual(["#gone"]);
    expect(comparison.onlyInB).toEqual(["#new"]);
    expect(comparison.differences).toEqual([]);
    expect(isEmpty(comparison)).toBe(false);
  });

  it("matches properties by name and ignores those only one capture recorded", () => {
    const older = capture({ "#tab": tab }, ["color", "height"]);
    const newer = capture(
      { "#tab": { style: { "anchor-scope": "none", color: "red", height: "36px" } } },
      ["anchor-scope", "color", "height"],
    );
    expect(isEmpty(compareCaptures(older, newer))).toBe(true);
    expect(isEmpty(compareCaptures(newer, older))).toBe(true);
  });

  it("matches elements by key, whatever their order", () => {
    const comparison = compareCaptures(
      capture({ "#tab": tab, "#bar": { style: { color: "blue" } } }),
      capture({ "#bar": { style: { color: "blue" } }, "#tab": tab }),
    );
    expect(isEmpty(comparison)).toBe(true);
  });
});
