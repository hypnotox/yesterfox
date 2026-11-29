import { describe, expect, it } from "vitest";
import {
  expressSelector,
  flattenNested,
  mayCoincide,
  restrictToReachable,
  subjectOf,
} from "../../src/generate/selectors.ts";

const shadow = { hosts: ["moz-button", "moz-toggle"] };

describe("expressSelector in a document sheet", () => {
  it("keeps selectors as they are", () => {
    expect(expressSelector(':root[uidensity="compact"], .tab > .x', "document", false)).toEqual({
      selector: ':root[uidensity="compact"], .tab > .x',
      unsupported: [],
    });
  });

  it("drops parts that only match a shadow host from the inside", () => {
    expect(
      expressSelector(":root, :host(.anonymous-content-host)", "document", false).selector,
    ).toBe(":root");
    expect(expressSelector(":host", "document", false)).toEqual({
      selector: undefined,
      unsupported: [],
    });
    expect(expressSelector(":host(.x) > slot", "document", false).selector).toBeUndefined();
  });

  it("keeps a part in which a shadow host is only one alternative", () => {
    expect(expressSelector(":is(:root, :host) > .x, :not(:host)", "document", false).selector).toBe(
      ":is(:root, :host) > .x, :not(:host)",
    );
  });

  it("reports ::part(), which a user stylesheet cannot match", () => {
    const expressed = expressSelector("#ai-action-button::part(button)", "document", false);
    expect(expressed.selector).toBeUndefined();
    expect(expressed.unsupported).toHaveLength(1);
  });
});

describe("expressSelector in a shadow tree's sheet", () => {
  it("names the hosts instead of :host and drops :root, which matches nothing there", () => {
    expect(expressSelector(":root, :host", shadow, false).selector).toBe(
      ":is(moz-button, moz-toggle)",
    );
    expect(expressSelector("*|*:root", shadow, false)).toEqual({
      selector: undefined,
      unsupported: [],
    });
  });

  it("keeps what :host() and what follows it require of the host", () => {
    expect(expressSelector(':host([type~="icon"]):hover', shadow, false).selector).toBe(
      ':is(moz-button, moz-toggle):is([type~="icon"]):hover',
    );
  });

  it("reports rules for elements inside the tree, which would apply in every tree", () => {
    for (const inner of [
      ".button-background",
      ":host .label",
      ":host > slot",
      ":host-context(x)",
    ]) {
      const expressed = expressSelector(inner, shadow, false);
      expect(expressed.selector, inner).toBeUndefined();
      expect(expressed.unsupported, inner).toHaveLength(1);
    }
  });

  it("keeps a nested rule that still means the host, and reports one that does not", () => {
    expect(expressSelector('&[type~="menuitem"]', shadow, true).selector).toBe(
      '&[type~="menuitem"]',
    );
    expect(expressSelector("& .label", shadow, true).unsupported).toHaveLength(1);
  });
});

describe("flattenNested", () => {
  it("leaves the selectors of a rule that is not nested as they are", () => {
    expect(flattenNested(undefined, "a, b > c")).toEqual(["a", "b > c"]);
  });

  it("writes the parent out where the nested selector refers to it or leaves it out", () => {
    expect(flattenNested(["#a"], "&:hover, > .x, .y &, &.z::before, .w")).toEqual([
      "#a:hover",
      "#a > .x",
      ".y #a",
      "#a.z::before",
      "#a .w",
    ]);
  });

  it("keeps a parent that names several elements together where it does not lead", () => {
    expect(flattenNested(["#a .b"], "&:hover, :root[c] &, button&")).toEqual([
      "#a .b:hover",
      ":root[c] :is(#a .b)",
      "button:is(#a .b)",
    ]);
  });

  it("stands a list of parents for any of them, as nesting does", () => {
    expect(flattenNested(["#a", ".b c"], "&:hover, > .x")).toEqual([
      ":is(#a, .b c):hover",
      ":is(#a, .b c) > .x",
    ]);
  });

  it("keeps a tag name first in its compound", () => {
    expect(flattenNested(["tab"], ".foo&, .x > &, :not(&)")).toEqual([
      ".foo:is(tab)",
      ".x > tab",
      ":not(tab)",
    ]);
    expect(flattenNested([".a"], "&div, .foo&")).toEqual(["div:is(.a)", ".foo.a"]);
    expect(flattenNested([".a", ".b"], "&div")).toEqual(["div:is(.a, .b)"]);
  });

  it("gives nothing for a rule nested in a pseudo-element's rule, which cannot match", () => {
    expect(flattenNested(["#a::before"], "&:hover")).toEqual([]);
    expect(flattenNested(["#a::before", "#b"], "&:hover, .x")).toEqual(["#b:hover", "#b .x"]);
  });

  it("does not take an ampersand in an attribute value for the parent", () => {
    expect(flattenNested(["#a"], '[label="a&b"]')).toEqual(['#a [label="a&b"]']);
  });
});

describe("subjectOf", () => {
  it("splits a selector at its pseudo-element and reads what the element must be", () => {
    expect(subjectOf("#a > xul|toolbarbutton.b:not(#x)::before")).toEqual({
      base: "#a > xul|toolbarbutton.b:not(#x)",
      tail: "::before",
      pseudo: "::before",
      id: undefined,
      type: "toolbarbutton",
      root: false,
    });
    expect(subjectOf(":root[lwtheme]").root).toBe(true);
    expect(subjectOf(":root .x").root).toBe(false);
    expect(subjectOf(":not(:root)").root).toBe(false);
    expect(subjectOf(".a > #b.c:hover")).toMatchObject({ tail: "", pseudo: "", id: "b" });
    expect(subjectOf(".a::part(b):hover")).toMatchObject({ base: ".a", pseudo: "::part" });
  });

  it("requires nothing that the selector only mentions inside a function or of another element", () => {
    for (const selector of [
      "#a .b",
      "tab > *",
      "*|*:root",
      "html|*:focus",
      ":is(tab, #a)",
      '[id="a"]',
    ]) {
      expect(subjectOf(selector), selector).toMatchObject({ id: undefined, type: undefined });
    }
  });
});

describe("mayCoincide", () => {
  const coincide = (a: string, b: string) => mayCoincide(subjectOf(a), subjectOf(b));

  it("rules out selectors that require different ids, tag names, or pseudo-elements", () => {
    expect(coincide("#a", "#b")).toBe(false);
    expect(coincide("tab.x", ".y > toolbar.x")).toBe(false);
    expect(coincide(".x::before", ".x")).toBe(false);
    expect(coincide(".x::before", ".x::after")).toBe(false);
  });

  it("allows everything else", () => {
    expect(coincide("#a", ".b")).toBe(true);
    expect(coincide("tab#a", "#a.c")).toBe(true);
    expect(coincide("xul|tab", "html|tab")).toBe(true);
    expect(coincide("#a .x::before", "#b .y::before")).toBe(true);
  });
});

describe("restrictToReachable", () => {
  const probed = {
    elementKinds: ["hbox", "tab"],
    unprobedHosts: ["sidebar-main"],
    builtDifferently: [".view"],
  };
  const unslotted = ":where(:not(:is(sidebar-main) > *, :is(.view), :is(.view) *))";

  it("lists the known kinds unless the selector names one, and leaves the root element alone", () => {
    expect(restrictToReachable(".bar::before, #a > tab.x, :root[lwtheme], & > .y", probed)).toBe(
      [
        `.bar:where(hbox, tab)${unslotted}::before`,
        `#a > tab.x${unslotted}`,
        ":root[lwtheme]",
        `& > .y:where(hbox, tab)${unslotted}`,
      ].join(", "),
    );
  });

  it("lists the kinds for a tag name that was not there when the sheets were probed", () => {
    expect(restrictToReachable("notification-message", probed)).toBe(
      `notification-message:where(hbox, tab)${unslotted}`,
    );
  });

  it("adds nothing when nothing is known to be missing", () => {
    expect(
      restrictToReachable(".bar", { elementKinds: [], unprobedHosts: [], builtDifferently: [] }),
    ).toBe(".bar");
  });
});
