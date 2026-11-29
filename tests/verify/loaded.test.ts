import { describe, expect, it } from "vitest";
import { checkLoaded } from "../../src/verify/loaded.ts";

const css = `
  @layer low { :root { --a: 1px !important; height: 2px; } .tab { --a: 2px !important; --b: 3px !important; } }
`;

describe("checkLoaded", () => {
  it("accepts a stylesheet that Firefox took as written", () => {
    expect(checkLoaded(css, { "--a": 2, "--b": 1 })).toEqual([]);
  });

  it("names the tokens of rules that Firefox dropped", () => {
    const problems = checkLoaded(css, { "--a": 1 });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /2 tokens.*--a \(2 written, 1 loaded\).*--b \(1 written, 0 loaded\)/,
    );
  });

  it("objects when Firefox has loaded no such stylesheet", () => {
    expect(checkLoaded(css, null)).toHaveLength(1);
  });
});
