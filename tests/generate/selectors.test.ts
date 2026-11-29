import { describe, expect, it } from "vitest";
import { expressSelector } from "../../src/generate/selectors.ts";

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
