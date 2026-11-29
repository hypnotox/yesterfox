import { describe, expect, it } from "vitest";
import { checkLoaded } from "../../src/verify/loaded.ts";

const css = `
  @property --a { syntax: "<length>"; inherits: true; initial-value: 0px; }
  @keyframes spin { to { height: 0; } }
  @layer low { :root { --a: 1px !important; height: 2px; } .tab { --a: 2px !important; --b: 3px !important; } }
`;

describe("checkLoaded", () => {
  it("accepts a stylesheet that Firefox took as written", () => {
    expect(checkLoaded(css, { "--a": 2, "--b": 1, height: 1 }, {})).toEqual([]);
  });

  it("names the properties of rules that Firefox dropped", () => {
    const problems = checkLoaded(css, { "--a": 1, height: 1 }, {});
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /2 properties.*--a \(2 written, 1 loaded\).*--b \(1 written, 0 loaded\)/,
    );
  });

  it("counts a shorthand as the longhands it sets, once for a block of declarations", () => {
    const written = ".tab { padding: 1px; padding: 2px; padding-left: 3px; }";
    const longhands = {
      padding: ["padding-top", "padding-left"],
      "padding-left": ["padding-left"],
    };
    expect(checkLoaded(written, { "padding-top": 1, "padding-left": 1 }, longhands)).toEqual([]);
    expect(checkLoaded(written, { "padding-left": 1 }, longhands)).toHaveLength(1);
  });

  it("counts what a rule declares around its nested rules as blocks of their own", () => {
    const written = `
      .tab { color: red; .label& { color: blue; } color: green; @media (prefers-contrast) { color: black; } }
    `;
    expect(checkLoaded(written, { color: 4 }, {})).toEqual([]);
    expect(checkLoaded(written, { color: 3 }, {})).toHaveLength(1);
  });

  it("objects when Firefox has loaded no such stylesheet", () => {
    expect(checkLoaded(css, null, {})).toHaveLength(1);
  });
});
