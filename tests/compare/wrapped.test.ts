import { describe, expect, it } from "vitest";
import { compareAcrossBuilds } from "../../src/compare/across.ts";
import { rekeyWrapped, type Wrapped } from "../../src/compare/wrapped.ts";
import { makeCapture } from "../helpers/capture.ts";

const ICON: Wrapped = {
  reference: "image",
  target: "box",
  parents: ["toolbarbutton", "toolbarbutton stack"],
  kindProperties: ["display"],
  versions: ["163.0"],
  reason: "test",
  evidence: "test",
};

const capture = (version: string) =>
  makeCapture(
    {
      "#back": {},
      "#back/box:1": { parent: "#back" },
      "#back/box:1/image:1": { parent: "#back/box:1" },
      "#back/box:1::before": { parent: "#back/box:1" },
      "#back/label:1": { parent: "#back" },
      // An icon after another box, which keeps its number as before the wrap.
      "#more": {},
      "#more/box:1": { parent: "#more" },
      "#more/box:1/image:1": { parent: "#more/box:1" },
      "#more/box:2": { parent: "#more" },
      "#more/box:2/label:1": { parent: "#more/box:2" },
      "#more/box:2/label:2": { parent: "#more/box:2" },
      "#down": {},
      "#down/stack:1": { parent: "#down" },
      "#down/stack:1/box:1": { parent: "#down/stack:1" },
      "#down/stack:1/box:2": { parent: "#down/stack:1" },
      "#down/stack:1/box:2/image:1": { parent: "#down/stack:1/box:2" },
      // A second box of the same form is the page's own, not a wrapper.
      "#ovf": {},
      "#ovf/box:1": { parent: "#ovf" },
      "#ovf/box:1/image:1": { parent: "#ovf/box:1" },
      "#ovf/box:2": { parent: "#ovf" },
      "#ovf/box:2/image:1": { parent: "#ovf/box:2" },
      // Not in a toolbar button.
      "#panel": {},
      "#panel/box:1": { parent: "#panel" },
      "#panel/box:1/image:1": { parent: "#panel/box:1" },
    },
    {
      version,
      hints: {
        "#back": "toolbarbutton[data-l10n-id=back]",
        "#more": "toolbarbutton",
        "#down": "toolbarbutton",
        "#ovf": "toolbarbutton",
        "#panel": "vbox",
      },
    },
  );

describe("rekeyWrapped", () => {
  it("keys a wrapper as the element it wraps, with its siblings and what is inside them", () => {
    const { capture: rekeyed, used } = rekeyWrapped(capture("163.0"), [ICON]);
    expect(rekeyed.elements.map(({ key }) => key)).toEqual([
      "#back",
      "#back/image:1",
      "#back/image:1/image:1",
      "#back/image:1::before",
      "#back/label:1",
      "#more",
      "#more/image:1",
      "#more/image:1/image:1",
      "#more/box:1",
      "#more/box:1/label:1",
      "#more/box:1/label:2",
      "#down",
      "#down/stack:1",
      "#down/stack:1/box:1",
      "#down/stack:1/image:1",
      "#down/stack:1/image:1/image:1",
      "#ovf",
      "#ovf/image:1",
      "#ovf/image:1/image:1",
      "#ovf/box:1",
      "#ovf/box:1/image:1",
      "#panel",
      "#panel/box:1",
      "#panel/box:1/image:1",
    ]);
    const hint = (key: string) => {
      const element = rekeyed.elements.find((each) => each.key === key);
      return element && rekeyed.values[element.hint];
    };
    expect(hint("#back/image:1")).toBe("image");
    expect(hint("#back/image:1/image:1")).toBe("image");
    expect(hint("#panel/box:1")).toBe("box");
    const wrappers = rekeyed.elements.filter((each) => each.wrapper).map((each) => each.key);
    expect(wrappers).toEqual([
      "#back/image:1",
      "#more/image:1",
      "#down/stack:1/image:1",
      "#ovf/image:1",
    ]);
    expect(used).toEqual([ICON]);
  });

  it("leaves out, on a wrapper only, what its kind of element gives it", () => {
    const icon = (display: string, color: string) => ({ style: { display, color } });
    const reference = makeCapture(
      {
        "#a": {},
        "#a/image:1": { parent: "#a", ...icon("inline-flex", "red") },
        "#b": {},
        "#b/image:1": { parent: "#b", ...icon("inline-flex", "red") },
      },
      { version: "161.0", hints: { "#a": "toolbarbutton", "#b": "vbox" } },
    );
    const target = makeCapture(
      {
        "#a": {},
        "#a/box:1": { parent: "#a", ...icon("flex", "blue") },
        "#a/box:1/image:1": { parent: "#a/box:1" },
        "#b": {},
        "#b/image:1": { parent: "#b", ...icon("flex", "red") },
      },
      { version: "163.0", hints: { "#a": "toolbarbutton", "#b": "vbox" } },
    );
    const known = { values: [], properties: [], mayPair: [], wrapped: [ICON] };
    const across = compareAcrossBuilds(reference, rekeyWrapped(target, [ICON]).capture, known, []);
    expect(across.comparison.differences.map(({ key, name }) => `${key} ${name}`)).toEqual([
      "#a/image:1 color",
      "#b/image:1 display",
    ]);
    expect(across.comparison.elementsOnlyInB).toEqual(["#a/image:1/image:1"]);
    expect(across.used.wrapped).toEqual([ICON]);
  });

  it("leaves a capture of another version as it is", () => {
    const other = capture("162.0");
    expect(rekeyWrapped(other, [ICON])).toEqual({ capture: other, used: [] });
  });
});
