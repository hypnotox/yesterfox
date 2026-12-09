import { describe, expect, it } from "vitest";
import { novaDeclared, physicalName } from "../../src/capture/declared.ts";
import type { Capture } from "../../src/capture/model.ts";
import { makeCapture } from "../helpers/capture.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';

const withDeclared = (declared: NonNullable<Capture["declared"]>): Capture => ({
  ...makeCapture({ "#sidebar-box": {}, "#sidebar-box/hbox:1": {} }),
  declared,
});

describe("novaDeclared", () => {
  it("names the properties that rules holding only with Nova set, as physical properties", () => {
    const capture = withDeclared({
      conditions: [
        [],
        [{ name: "media", params: NOVA }],
        [{ name: "media", params: `not ${NOVA}` }],
        [
          { name: "supports", params: "(display: grid)" },
          { name: "media", params: `(${NOVA}) and (prefers-contrast)` },
        ],
        [{ name: "media", params: `(${NOVA}) or (prefers-contrast)` }],
      ],
      names: ["padding-inline-start", "color", "border-start-end-radius", "margin-top", "width"],
      elements: [
        [
          [0, [1]],
          [1, [0, 2]],
          [2, [3]],
        ],
        [
          [3, [1]],
          [4, [4]],
        ],
      ],
    });
    expect(novaDeclared(capture)).toEqual(
      new Map([
        ["#sidebar-box", new Set(["padding-left", "border-top-right-radius"])],
        ["#sidebar-box/hbox:1", new Set(["color", "width"])],
      ]),
    );
  });

  it("refuses a capture that did not record what was declared", () => {
    expect(() => novaDeclared(makeCapture({ "#a": {} }))).toThrow(/declared/);
  });

  it("refuses a capture where no rule under the Nova pref sets anything", () => {
    // As when Firefox wrote the condition so that it no longer reads as the
    // pref's: a gate on this map would then pass on seeing nothing.
    const capture = withDeclared({
      conditions: [
        [],
        [{ name: "media", params: `not ${NOVA}` }],
        [{ name: "media", params: "(prefers-contrast)" }],
      ],
      names: ["color"],
      elements: [
        [
          [0, [0]],
          [1, [0]],
        ],
        [[2, [0]]],
      ],
    });
    expect(() => novaDeclared(capture)).toThrow(/Nova/);
  });
});

describe("physicalName", () => {
  it.each([
    ["padding-inline-start", "padding-left"],
    ["margin-inline-end", "margin-right"],
    ["border-block-start-color", "border-top-color"],
    ["border-inline-end-width", "border-right-width"],
    ["inset-block-end", "bottom"],
    ["inset-inline-start", "left"],
    ["border-end-start-radius", "border-bottom-left-radius"],
    ["inline-size", "width"],
    ["max-block-size", "max-height"],
    ["contain-intrinsic-inline-size", "contain-intrinsic-width"],
    ["overflow-block", "overflow-y"],
    ["overscroll-behavior-inline", "overscroll-behavior-x"],
    ["scroll-padding-block-start", "scroll-padding-top"],
    ["padding-left", "padding-left"],
    ["color", "color"],
  ])("maps %s to %s", (logical, physical) => {
    expect(physicalName(logical)).toBe(physical);
  });
});
