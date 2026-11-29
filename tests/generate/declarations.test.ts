import { describe, expect, it } from "vitest";
import {
  readDeclarations,
  replayLayers,
  withoutHairline,
} from "../../src/generate/declarations.ts";
import { EVERY_TREE } from "../../src/generate/selectors.ts";
import { occurrencesOf } from "../helpers/sheets.ts";

/** For each token of one sheet: what a user stylesheet can say of its rule's selectors, and what it cannot. */
const read = (where: "document" | "shadow", css: string) => {
  const spec =
    where === "shadow"
      ? { shadow: { "moz-button": ["sheet.css"] }, texts: { "sheet.css": css } }
      : { document: ["sheet.css"], texts: { "sheet.css": css } };
  const { declared } = readDeclarations(occurrencesOf(spec), (prop) => prop.startsWith("--"));
  return Object.fromEntries(
    declared.map((each) => [
      each.prop,
      {
        kept: each.subjects.map((subject) => subject.base + subject.tail),
        lost: each.inexpressible.map(({ part }) => part),
      },
    ]),
  );
};
const HOST = ":is(moz-button)";

describe("readDeclarations", () => {
  it("names a shadow tree's host, also from a rule nested in the host's rule", () => {
    expect(
      read(
        "shadow",
        ":host { --a: 1; &[open] { --b: 1; &:hover { --c: 1; } } & .label { --d: 1; } }",
      ),
    ).toEqual({
      "--a": { kept: [HOST], lost: [] },
      "--b": { kept: [`${HOST}[open]`], lost: [] },
      "--c": { kept: [`${HOST}[open]:hover`], lost: [] },
      "--d": { kept: [], lost: [":host .label"] },
    });
  });

  it("keeps the host among several parents, and drops what cannot match in the tree", () => {
    expect(read("shadow", ":host(.a), :host(.b) { &[x] { --a: 1; } }")["--a"]?.kept).toEqual([
      `:is(${HOST}:is(.a), ${HOST}:is(.b))[x]`,
    ]);
    // A shadow tree has no root element: nothing of it is kept, and nothing is a loss.
    expect(read("shadow", ":root, :host { --a: 1; &[x] { --b: 1; } & .y { --c: 1; } }")).toEqual({
      "--a": { kept: [HOST], lost: [] },
      "--b": { kept: [`${HOST}[x]`], lost: [] },
      "--c": { kept: [], lost: [":host .y"] },
    });
    expect(read("shadow", ":root { --a: 1; .z { --b: 1; } }")).toEqual({
      "--a": { kept: [], lost: [] },
      "--b": { kept: [], lost: [] },
    });
  });

  it("takes what is nested in a selector it cannot express as lost with it", () => {
    expect(read("shadow", ":host, .inner { &[x] { --a: 1; } }")["--a"]).toEqual({
      kept: [`${HOST}[x]`],
      lost: [".inner[x]"],
    });
    expect(read("shadow", ":host { .x { --a: 1; &:hover { --b: 1; } } }")).toEqual({
      "--a": { kept: [], lost: [":host .x"] },
      "--b": { kept: [], lost: [":host .x:hover"] },
    });
    const { declared } = readDeclarations(
      occurrencesOf({
        shadow: { "moz-button": ["sheet.css"] },
        texts: { "sheet.css": ":host { ::slotted(a) { --a: 1; } }" },
      }),
      () => true,
    );
    expect(declared[0]?.inexpressible).toEqual([
      { part: ":host ::slotted(a)", reason: EVERY_TREE },
    ]);
  });

  it("drops a document's selectors that need a shadow host, and flattens the rest", () => {
    expect(read("document", ":root, :host { --a: 1; &[x] { --b: 1; } & .y { --c: 1; } }")).toEqual({
      "--a": { kept: [":root"], lost: [] },
      "--b": { kept: [":root[x]"], lost: [] },
      "--c": { kept: [":root .y"], lost: [] },
    });
    expect(read("document", ".a, :host(.b) { & .c { --a: 1; } }")["--a"]?.kept).toEqual([".a .c"]);
    expect(read("document", ".a { .b { & > .d, .e & { --a: 1; } } }")["--a"]?.kept).toEqual([
      ".a .b > .d",
      ".e :is(.a .b)",
    ]);
  });

  it("reads nothing from a rule nested in a pseudo-element's rule, which matches nothing", () => {
    expect(read("document", "a::before { --a: 1; &:hover { --b: 1; } }")).toEqual({
      "--a": { kept: ["a::before"], lost: [] },
    });
    expect(read("document", "a::before, b { &:hover { --a: 1; } }")["--a"]?.kept).toEqual([
      "b:hover",
    ]);
  });

  it("keeps a token's value as written and a property's without its comments", () => {
    const { declared } = readDeclarations(
      occurrencesOf({
        document: ["sheet.css"],
        texts: {
          "sheet.css":
            ":root { --a: calc(2px /* border */ + 1px); WIDTH: calc(2px /* border */ + 1px); }",
        },
      }),
      () => true,
    );
    expect(declared.map((each) => [each.prop, each.value])).toEqual([
      ["--a", "calc(2px /* border */ + 1px)"],
      ["width", "calc(2px  + 1px)"],
    ]);
  });
});

describe("replayLayers", () => {
  it("orders normal layers as Firefox does and important ones the other way round", () => {
    const layers = replayLayers("part", ["one", "two"]);
    expect(layers.order).toEqual([
      "part-shadow-one",
      "part-shadow-two",
      "part-shadow-unlayered",
      "part-document-one",
      "part-document-two",
      "part-document-unlayered",
      "part-important-document-unlayered",
      "part-important-document-two",
      "part-important-document-one",
      "part-important-shadow-unlayered",
      "part-important-shadow-two",
      "part-important-shadow-one",
    ]);
    expect(layers.nameOf({ hosts: ["a"] }, "two", true)).toBe("part-important-shadow-two");
  });
});

describe("withoutHairline", () => {
  it("writes one device pixel as one CSS pixel", () => {
    expect(withoutHairline("calc(2 * env( hairline ))")).toBe("calc(2 * 1.0px)");
  });
});
