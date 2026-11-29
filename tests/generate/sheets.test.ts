import { describe, expect, it } from "vitest";
import { namespacesOf, wordsInValues } from "../../src/generate/sheets.ts";
import { nameOf, occurrencesOf } from "../helpers/sheets.ts";

describe("sheetOccurrences", () => {
  it("puts an imported sheet ahead of the sheet that imports it, with the import's condition", () => {
    const occurrences = occurrencesOf({
      document: ["browser.css"],
      texts: {
        "browser.css":
          '@import url("urlbar/view.css") not -moz-pref("browser.nova.enabled");\n@import "tokens.css";\n:root {}',
        "urlbar/view.css": '@import url("../shared.css");',
        "shared.css": "",
        "tokens.css": "",
      },
    });
    expect(occurrences.map(nameOf)).toEqual([
      "shared.css",
      "urlbar/view.css",
      "tokens.css",
      "browser.css",
    ]);
    expect(occurrences.map((o) => o.importConditions)).toEqual([
      ['not -moz-pref("browser.nova.enabled")'],
      ['not -moz-pref("browser.nova.enabled")'],
      [],
      [],
    ]);
    expect(occurrences.every((o) => o.tree === "document")).toBe(true);
  });

  it("lists a sheet of several kinds of shadow tree once, in an order all of them agree with", () => {
    const occurrences = occurrencesOf({
      shadow: {
        "moz-button": ["moz-button.css", "shared.css"],
        "moz-checkbox": ["common.css", "shared.css"],
        "moz-toggle": ["common.css", "moz-toggle.css", "shared.css"],
      },
      texts: { "moz-button.css": "", "shared.css": "", "common.css": "", "moz-toggle.css": "" },
    });
    expect(occurrences.map(nameOf)).toEqual([
      "moz-button.css",
      "common.css",
      "moz-toggle.css",
      "shared.css",
    ]);
    expect(occurrences.map((o) => o.tree)).toEqual([
      { hosts: ["moz-button"] },
      { hosts: ["moz-checkbox", "moz-toggle"] },
      { hosts: ["moz-toggle"] },
      { hosts: ["moz-button", "moz-checkbox", "moz-toggle"] },
    ]);
  });

  it("places a sheet that one shadow tree loads twice where it applies last", () => {
    const occurrences = occurrencesOf({
      shadow: { "sidebar-main": ["toolbar.css", "sidebar.css", "toolbar.css"] },
      texts: { "toolbar.css": "", "sidebar.css": "" },
    });
    expect(occurrences.map(nameOf)).toEqual(["sidebar.css", "toolbar.css"]);
  });

  it("keeps a sheet that the document loads twice in both places", () => {
    const occurrences = occurrencesOf({
      document: ["panel.css", "browser.css", "panel.css"],
      texts: { "panel.css": "", "browser.css": "" },
    });
    expect(occurrences.map(nameOf)).toEqual(["panel.css", "browser.css", "panel.css"]);
  });

  it("refuses what it cannot lay out", () => {
    const texts = { "a.css": "", "b.css": "" };
    expect(() =>
      occurrencesOf({ shadow: { one: ["a.css", "b.css"], two: ["b.css", "a.css"] }, texts }),
    ).toThrow(/conflicting orders/);
    expect(() =>
      occurrencesOf({
        document: ["a.css"],
        texts: { "a.css": '@import "b.css" layer(x);', "b.css": "" },
      }),
    ).toThrow(/not modelled/);
    expect(() =>
      occurrencesOf({ document: ["a.css"], texts: { "a.css": '@import "missing.css";' } }),
    ).toThrow(/no text/);
  });
});

describe("wordsInValues", () => {
  it("lists the words of declaration values, without functions, strings, and URLs", () => {
    expect(
      wordsInValues({
        "chrome://test/skin/a.css": `
          :root { --a: -moz-headerbar; color: light-dark(Canvas, var(--b, #fff)); }
          .tab { background: url(chrome://x/y.svg) no-repeat; content: "hidden text"; }
        `,
      }),
    ).toEqual(["-moz-headerbar", "Canvas", "no-repeat"]);
  });
});

describe("namespacesOf", () => {
  it("collects the prefixes the sheets declare and leaves default namespaces out", () => {
    const occurrences = occurrencesOf({
      document: ["a.css", "b.css"],
      texts: {
        "a.css": '@namespace url("http://www.w3.org/1999/xhtml");\n@namespace xul url("xul");',
        "b.css": '@namespace html "http://www.w3.org/1999/xhtml";',
      },
    });
    expect(namespacesOf(occurrences)).toEqual({
      xul: "xul",
      html: "http://www.w3.org/1999/xhtml",
    });
  });

  it("refuses two meanings for one prefix", () => {
    const occurrences = occurrencesOf({
      document: ["a.css", "b.css"],
      texts: { "a.css": '@namespace x url("one");', "b.css": '@namespace x url("two");' },
    });
    expect(() => namespacesOf(occurrences)).toThrow(/prefix x differently/);
  });
});
