import { describe, expect, it } from "vitest";
import { deriveTokenRestore } from "../../src/generate/tokens.ts";
import { declarationsOf, occurrencesOf } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';

/** Derives from one document sheet. */
const fromDocument = (css: string) =>
  deriveTokenRestore(occurrencesOf({ document: ["browser.css"], texts: { "browser.css": css } }));

describe("deriveTokenRestore", () => {
  it("cancels Nova's declaration and states Proton's again, both to win over Firefox's own", () => {
    const { css, report } = fromDocument(`
      :root { --tab-min-height: 36px; --untouched: 1px; }
      @media ${NOVA} { :root { --tab-min-height: 32px; } }
    `);
    expect(declarationsOf(css)).toEqual([
      {
        layer: "yesterfox-cancel",
        media: [],
        selector: ":root",
        prop: "--tab-min-height",
        value: "inherit",
        important: true,
      },
      {
        layer: "yesterfox-document-unlayered",
        media: [],
        selector: ":root",
        prop: "--tab-min-height",
        value: "36px",
        important: true,
      },
    ]);
    expect(report).toMatchObject({ tokens: 1, novaOnly: [], cancelled: 1, replayed: 1 });
  });

  it("restores a token whose Proton value is only in a block for Nova being off", () => {
    const { css } = fromDocument(`
      :root { --link-color: purple; }
      @media not ${NOVA} { :root { --link-color: blue; } }
    `);
    const replayed = declarationsOf(css).filter((d) => d.layer !== "yesterfox-cancel");
    expect(replayed.map((d) => d.value)).toEqual(["purple", "blue"]);
    expect(replayed.every((d) => d.media.length === 0 && d.important)).toBe(true);
  });

  it("never mentions the Nova pref, and keeps every other condition as written", () => {
    const vertical = '-moz-pref("sidebar.verticalTabs")';
    const { css } = fromDocument(`
      @media ${NOVA} and (not ${vertical}) { :root { --gap: 2px; } }
      @media (not ${NOVA}) and (prefers-contrast) { :root { --gap: 4px; } }
      @media ${vertical} { :root { --gap: 6px; } }
    `);
    expect(css).not.toContain("browser.nova.enabled");
    expect(declarationsOf(css).map((d) => [d.layer, d.media, d.value])).toEqual([
      ["yesterfox-cancel", [`(not ${vertical})`], "inherit"],
      ["yesterfox-document-unlayered", ["(prefers-contrast)"], "4px"],
      ["yesterfox-document-unlayered", [vertical], "6px"],
    ]);
  });

  it("keeps Firefox's order of precedence: its layers, then unlayered rules, then important ones", () => {
    const { css, layers } = fromDocument(`
      @layer tokens-foundation, tokens-brand;
      @layer tokens-brand { :root { --radius: 4px; } }
      @layer tokens-foundation { :root { --radius: 2px; } }
      panel { --radius: 0px !important; }
      #popup { --radius: 8px; }
      @media ${NOVA} { :root { --radius: 24px; } }
    `);
    expect(layers).toEqual([
      "yesterfox-cancel",
      "yesterfox-document-tokens-foundation",
      "yesterfox-document-tokens-brand",
      "yesterfox-document-unlayered",
      "yesterfox-important",
    ]);
    const layerOf = (value: string) => declarationsOf(css).find((d) => d.value === value)?.layer;
    expect(layerOf("2px")).toBe("yesterfox-document-tokens-foundation");
    expect(layerOf("4px")).toBe("yesterfox-document-tokens-brand");
    expect(layerOf("8px")).toBe("yesterfox-document-unlayered");
    expect(layerOf("0px")).toBe("yesterfox-important");
  });

  it("cancels a token that only Nova has, and lists it", () => {
    const { css, report } = fromDocument(`@media ${NOVA} { .tab { --tab-glow: 2px; } }`);
    expect(declarationsOf(css)).toEqual([
      {
        layer: "yesterfox-cancel",
        media: [],
        selector: ".tab",
        prop: "--tab-glow",
        value: "inherit",
        important: true,
      },
    ]);
    expect(report.novaOnly).toEqual(["--tab-glow"]);
  });

  it("treats a sheet by the tree it applies in", () => {
    const tokens = `:root, :host { --size: 16px; } @media ${NOVA} { :root, :host { --size: 20px; } }`;
    const { css, layers } = deriveTokenRestore(
      occurrencesOf({
        document: ["tokens.css"],
        shadow: { "moz-toggle": ["tokens.css", "toggle.tokens.css"], "moz-button": ["tokens.css"] },
        texts: {
          "tokens.css": tokens,
          "toggle.tokens.css": `:root, :host { --toggle: 1px; } @media ${NOVA} { :host { --toggle: 2px; } .knob { --toggle: 3px; } }`,
        },
      }),
    );
    const replayed = declarationsOf(css).filter((d) => d.layer !== "yesterfox-cancel");
    expect(replayed.map((d) => [d.layer, d.selector, d.prop])).toEqual([
      ["yesterfox-shadow-unlayered", ":is(moz-toggle, moz-button)", "--size"],
      ["yesterfox-shadow-unlayered", ":is(moz-toggle)", "--toggle"],
      ["yesterfox-document-unlayered", ":root", "--size"],
    ]);
    expect(layers.indexOf("yesterfox-shadow-unlayered")).toBeLessThan(
      layers.indexOf("yesterfox-document-unlayered"),
    );
  });

  it("reports rules it cannot carry over, unless the document's copy of the sheet covers them", () => {
    const sheet = `.knob { --knob: 1px; } @media ${NOVA} { .knob { --knob: 2px; } }`;
    const shadowOnly = deriveTokenRestore(
      occurrencesOf({ shadow: { "moz-toggle": ["toggle.css"] }, texts: { "toggle.css": sheet } }),
    );
    expect(shadowOnly.css).toBe("");
    expect(shadowOnly.report.unsupported).toEqual([
      expect.objectContaining({ url: "chrome://test/skin/toggle.css", selector: ".knob" }),
    ]);
    const alsoInDocument = deriveTokenRestore(
      occurrencesOf({
        document: ["toggle.css"],
        shadow: { "moz-toggle": ["toggle.css"] },
        texts: { "toggle.css": sheet },
      }),
    );
    expect(alsoInDocument.report.unsupported).toEqual([]);
    expect(declarationsOf(alsoInDocument.css)).toHaveLength(2);
  });

  it("follows a sheet imported only with Nova off, and cancels one imported only with Nova on", () => {
    const { css } = deriveTokenRestore(
      occurrencesOf({
        document: ["browser.css"],
        texts: {
          "browser.css": `@import "view-nova.css" ${NOVA};\n@import "view-proton.css" not ${NOVA};\n:root { --view-gap: 1px; }`,
          "view-nova.css": ":root { --view-gap: 8px; --view-pad: 6px; }",
          "view-proton.css": ":root { --view-gap: 4px; --view-pad: 2px; }",
        },
      }),
    );
    const flat = declarationsOf(css);
    expect(flat.filter((d) => d.layer === "yesterfox-cancel").map((d) => d.prop)).toEqual([
      "--view-gap",
      "--view-pad",
    ]);
    expect(flat.filter((d) => d.layer !== "yesterfox-cancel").map((d) => d.value)).toEqual([
      "4px",
      "2px",
      "1px",
    ]);
  });

  it("replaces env(hairline), which user stylesheets do not have, and says so", () => {
    const { css, report } = fromDocument(`
      :root { --pad: round(up, 1px, env(hairline)); }
      @media ${NOVA} { :root { --pad: 3px; } }
    `);
    expect(declarationsOf(css).at(-1)?.value).toBe("round(up, 1px, 1px)");
    expect(report.substituted).toHaveLength(1);
  });

  it("uses a sheet that applies twice only where it applies last", () => {
    const { css } = deriveTokenRestore(
      occurrencesOf({
        document: ["panel.css", "browser.css", "panel.css"],
        texts: {
          "panel.css": `:root { --panel: 1px; } @media ${NOVA} { :root { --panel: 2px; } }`,
          "browser.css": ":root { --panel: 5px; }",
        },
      }),
    );
    const replayed = declarationsOf(css).filter((d) => d.layer !== "yesterfox-cancel");
    expect(replayed.map((d) => d.value)).toEqual(["5px", "1px"]);
  });
});
