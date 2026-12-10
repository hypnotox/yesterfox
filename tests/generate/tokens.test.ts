import { describe, expect, it } from "vitest";
import { deriveTokenRestore } from "../../src/generate/tokens.ts";
import { buildsOf, declarationsOf } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';

/** What a rule on the root element carries so that it gives way to the root's own style. */
const unlessInline = (token: string) => `:where(:not([style*="${token}:"]))`;

/** Derives from one document sheet. */
const fromDocument = (css: string) =>
  deriveTokenRestore(buildsOf({ document: ["browser.css"], texts: { "browser.css": css } }));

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
        selector: `:root${unlessInline("--tab-min-height")}`,
        prop: "--tab-min-height",
        value: "inherit",
        important: true,
      },
      {
        layer: "yesterfox-document-unlayered",
        media: [],
        selector: `:root${unlessInline("--tab-min-height")}`,
        prop: "--tab-min-height",
        value: "36px",
        important: true,
      },
    ]);
    expect(report).toMatchObject({ restored: 1, novaOnly: [], cancelling: 1, replayed: 1 });
  });

  it("gives way on the root element to a value in its own style, as Firefox's declarations do", () => {
    // Themes set their colours in the root element's style attribute. That
    // beats Firefox's declarations, except those it marks important, and it
    // cannot be on another element or on a pseudo-element.
    const { css } = fromDocument(`
      :root, #bar, :root::before { --gap: 1px; }
      :root { --fixed: 1px !important; }
      :root[lwtheme] .tab { --gap: 3px; }
      @media ${NOVA} { :root { --gap: 2px; --fixed: 2px !important; } }
    `);
    expect(declarationsOf(css).map((d) => `${d.layer} | ${d.selector} | ${d.prop}`)).toEqual([
      `yesterfox-cancel | :root${unlessInline("--gap")} | --gap`,
      "yesterfox-cancel | :root | --fixed",
      `yesterfox-document-unlayered | :root${unlessInline("--gap")}, #bar, :root::before | --gap`,
      "yesterfox-document-unlayered | :root[lwtheme] .tab | --gap",
      "yesterfox-important-document-unlayered | :root | --fixed",
    ]);
  });

  it("reaches only kinds of element that were there when the sheets were probed", () => {
    const { css } = deriveTokenRestore(
      buildsOf({
        document: ["browser.css"],
        shadow: { "moz-button": ["button.css"] },
        texts: {
          "browser.css": `
            .bar::before { --gap: 1px; &:hover > .x { --gap: 2px; } }
            @media ${NOVA} { .bar::before { --gap: 3px; } }
          `,
          "button.css": `:host { --gap: 4px; } @media ${NOVA} { :host { --gap: 5px; } }`,
        },
      }),
      {
        elementKinds: ["hbox", "tab"],
        unprobedHosts: ["sidebar-main"],
        builtDifferently: [".view"],
      },
    );
    const apart = ":where(:not(:is(sidebar-main) > *, :is(.view), :is(.view) *))";
    const known = `:where(hbox, tab)${apart}`;
    const selectors = declarationsOf(css)
      .filter((d) => !d.layer?.startsWith("yesterfox-apart"))
      .map((d) => d.selector);
    // The rule nested in the pseudo-element's rule matches nothing in Firefox either.
    expect([...new Set(selectors)]).toEqual([`.bar${known}::before`, `:is(moz-button)${apart}`]);
  });

  it("hands Nova's tokens back to a part of the window that is left to Nova", () => {
    const { css, tokens, report } = deriveTokenRestore(
      buildsOf({
        document: ["browser.css"],
        texts: {
          "browser.css": `
            :root { --gap: 1px; --wide: calc(var(--gap) * 2); --other: 5px; }
            #bar, #bar::before { --gap: 3px; }
            @media ${NOVA} { :root[lwtheme] { --gap: 2px; } }
            @media not ${NOVA} { :root { --old: 9px; --gap: 4px; } }
          `,
        },
      }),
      { elementKinds: [], unprobedHosts: [], builtDifferently: [".view"] },
    );
    const apart = declarationsOf(css).filter((d) => d.layer?.startsWith("yesterfox-apart"));
    expect(apart.map((d) => `${d.layer} | ${d.selector} { ${d.prop}: ${d.value} }`)).toEqual([
      `yesterfox-apart-none | :root${unlessInline("--gap")} :is(.view) { --gap: initial }`,
      `yesterfox-apart-none | :root${unlessInline("--old")} :is(.view) { --old: initial }`,
      `yesterfox-apart-root-unlayered | :root${unlessInline("--gap")} :is(.view) { --gap: 1px }`,
      `yesterfox-apart-root-unlayered | :root${unlessInline("--wide")} :is(.view) { --wide: calc(var(--gap) * 2) }`,
      `yesterfox-apart-root-unlayered | :root[lwtheme]${unlessInline("--gap")} :is(.view) { --gap: 2px }`,
      "yesterfox-apart-between-unlayered | #bar :is(.view) { --gap: 3px }",
    ]);
    expect(apart.every((d) => d.important && d.media.length === 0)).toBe(true);
    // The rules for everything else keep out of the part.
    const others = declarationsOf(css).filter((d) => !d.layer?.startsWith("yesterfox-apart"));
    expect(others.find((d) => d.selector.startsWith("#bar"))?.selector).toBe(
      "#bar:where(:not(:is(.view), :is(.view) *)), #bar:where(:not(:is(.view), :is(.view) *))::before",
    );
    expect(tokens).toEqual(["--gap", "--old", "--wide"]);
    expect(report).toMatchObject({ handedBack: 4, restored: 2 });
  });

  it("hands back Firefox's important declarations in Firefox's order of layers", () => {
    const { layers } = deriveTokenRestore(
      buildsOf({
        document: ["browser.css"],
        texts: {
          "browser.css": `
            @layer one, two;
            @layer one { #bar { --gap: 1px !important; } }
            @layer two { #bar { --gap: 2px !important; } }
            #bar { --gap: 3px !important; --gap: 4px; }
            @media ${NOVA} { :root { --gap: 5px; } }
          `,
        },
      }),
      { elementKinds: [], unprobedHosts: [], builtDifferently: [".view"] },
    );
    // A later layer wins, so the first of Firefox's layers comes last. The
    // token the restore states a value of is taken from the part beneath all.
    expect(layers.filter((layer) => layer.startsWith("yesterfox-apart"))).toEqual([
      "yesterfox-apart-none",
      "yesterfox-apart-root-unlayered",
      "yesterfox-apart-between-unlayered",
      "yesterfox-apart-between-important-unlayered",
      "yesterfox-apart-between-important-two",
      "yesterfox-apart-between-important-one",
    ]);
  });

  it("restores a token whose Proton value is only in a block for Nova being off", () => {
    const { css, tokens } = fromDocument(`
      :root { --link-color: purple; }
      @media not ${NOVA} { :root { --link-color: blue; } }
    `);
    const replayed = declarationsOf(css).filter((d) => d.layer !== "yesterfox-cancel");
    expect(replayed.map((d) => d.value)).toEqual(["purple", "blue"]);
    expect(replayed.every((d) => d.media.length === 0 && d.important)).toBe(true);
    expect(tokens).toEqual(["--link-color"]);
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

  it("keeps Firefox's order of precedence: its layers, then unlayered rules, then important ones the other way round", () => {
    const { css, layers } = fromDocument(`
      @layer tokens-foundation, tokens-brand;
      @layer tokens-brand { :root { --radius: 4px; } panel { --radius: 1px !important; } }
      @layer tokens-foundation { :root { --radius: 2px; } panel { --radius: 3px !important; } }
      panel { --radius: 0px !important; }
      #popup { --radius: 8px; }
      @media ${NOVA} { :root { --radius: 24px; } }
    `);
    // Among a user stylesheet's important declarations a later layer wins.
    expect(layers).toEqual([
      "yesterfox-cancel",
      "yesterfox-document-tokens-foundation",
      "yesterfox-document-tokens-brand",
      "yesterfox-document-unlayered",
      "yesterfox-important-document-unlayered",
      "yesterfox-important-document-tokens-brand",
      "yesterfox-important-document-tokens-foundation",
    ]);
    const layerOf = (value: string) => declarationsOf(css).find((d) => d.value === value)?.layer;
    expect(layerOf("2px")).toBe("yesterfox-document-tokens-foundation");
    expect(layerOf("4px")).toBe("yesterfox-document-tokens-brand");
    expect(layerOf("8px")).toBe("yesterfox-document-unlayered");
    expect(layerOf("0px")).toBe("yesterfox-important-document-unlayered");
    expect(layerOf("3px")).toBe("yesterfox-important-document-tokens-foundation");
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
    expect(report).toMatchObject({ novaOnly: ["--tab-glow"], restored: 0 });
  });

  it("treats a sheet by the tree it applies in", () => {
    const tokens = `:root, :host { --size: 16px; } @media ${NOVA} { :root, :host { --size: 20px; } }`;
    const { css, layers } = deriveTokenRestore(
      buildsOf({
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
      ["yesterfox-document-unlayered", `:root${unlessInline("--size")}`, "--size"],
    ]);
    expect(layers.indexOf("yesterfox-shadow-unlayered")).toBeLessThan(
      layers.indexOf("yesterfox-document-unlayered"),
    );
  });

  it("reports a rule it cannot carry over, if the rule holds something that depends on the pref", () => {
    const sheet = `.knob { --knob: 1px; } @media ${NOVA} { .knob { --knob: 2px; } }`;
    const shadowOnly = deriveTokenRestore(
      buildsOf({ shadow: { "moz-toggle": ["toggle.css"] }, texts: { "toggle.css": sheet } }),
    );
    expect(shadowOnly.css).toBe("");
    expect(shadowOnly.report).toMatchObject({ cancelling: 0, replayed: 0, restored: 0 });
    // Only Nova's rule is a loss. Firefox's unconditional one still applies by itself.
    expect(shadowOnly.report.unsupported).toEqual([
      expect.objectContaining({ url: "chrome://test/skin/toggle.css", selector: ".knob" }),
    ]);
    const unconditional = deriveTokenRestore(
      buildsOf({
        shadow: { "moz-toggle": ["toggle.css"] },
        texts: { "toggle.css": `.knob { --knob: 1px; } @media ${NOVA} { :host { --knob: 2px; } }` },
      }),
    );
    expect(unconditional.report.unsupported).toEqual([]);

    // The document's copy of a sheet is carried over and applies in every tree.
    const alsoInDocument = deriveTokenRestore(
      buildsOf({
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
      buildsOf({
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
    expect(declarationsOf(css).at(-1)?.value).toBe("round(up, 1px, 1.0px)");
    expect(report.substituted).toEqual(["--pad"]);
  });

  it("states both where taking a rule out of its condition leaves two, the later of which wins", () => {
    const { css } = fromDocument(`
      :root {
        --urlbar-height: 32px;
        @media not ${NOVA} { --urlbar-height: 30px; }
        &[uidensity="compact"] { --urlbar-height: 26px; }
      }
    `);
    const replayed = declarationsOf(css).filter((d) => d.layer !== "yesterfox-cancel");
    expect(replayed.map((d) => [d.selector, d.value])).toEqual([
      [`:root${unlessInline("--urlbar-height")}`, "32px"],
      [`:root${unlessInline("--urlbar-height")}`, "30px"],
      [`:root[uidensity="compact"]${unlessInline("--urlbar-height")}`, "26px"],
    ]);
  });

  it("carries over the namespace prefixes that selectors use", () => {
    const { css, namespaces } = fromDocument(`
      @namespace xul url("http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul");
      @namespace html "http://www.w3.org/1999/xhtml";
      @namespace url("http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul");
      xul|findbar { --findbar-height: 32px; }
      @media not ${NOVA} { xul|findbar { --findbar-height: 28px; } }
    `);
    expect(namespaces).toEqual({
      xul: "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul",
      html: "http://www.w3.org/1999/xhtml",
    });
    expect(declarationsOf(css).map((d) => d.selector)).toEqual(["xul|findbar", "xul|findbar"]);
  });

  it("keeps a document rule in which a shadow host is only one alternative", () => {
    const { css } = fromDocument(`
      :is(:root, :host) { --gap: 1px; }
      @media ${NOVA} { :is(:root, :host) { --gap: 2px; } }
    `);
    expect(declarationsOf(css).map((d) => d.selector)).toEqual([
      ":is(:root, :host)",
      ":is(:root, :host)",
    ]);
  });

  it("undoes what holds with Nova or under another condition, and states it again under that condition", () => {
    const vertical = '-moz-pref("sidebar.verticalTabs")';
    const { css } = fromDocument(`
      :root { --gap: 0px; }
      @media ${vertical} or ${NOVA} { :root { --gap: 1px; } }
    `);
    expect(declarationsOf(css).map((d) => `${d.layer} | ${d.media.join()} | ${d.value}`)).toEqual([
      "yesterfox-cancel |  | inherit",
      "yesterfox-document-unlayered |  | 0px",
      `yesterfox-document-unlayered | ${vertical} | 1px`,
    ]);
  });

  it("keeps a token's value as written, comments included", () => {
    const { css } = fromDocument(`
      :root { --size: calc(32px - 2px /* border */); }
      @media ${NOVA} { :root { --size: 24px; } }
    `);
    expect(css).toContain("--size: calc(32px - 2px /* border */) !important;");
  });

  it("refuses what it does not model, rather than leave it out", () => {
    expect(() =>
      fromDocument(`@scope (.tab) { @media ${NOVA} { :scope { --gap: 1px; } } }`),
    ).toThrow(/@scope are not modelled/);
    expect(() => fromDocument(`@layer a { @layer b { :root { --gap: 1px; } } }`)).toThrow(
      /Nested or unnamed cascade layers/,
    );
    // Animations and the like hold nothing that is carried over.
    expect(fromDocument("@keyframes pulse { from { --gap: 1px; } }").css).toBe("");
  });

  it("cancels a token new in the target that Nova overrides, and states the target's own value beneath Proton's", () => {
    const { css, layers, report } = deriveTokenRestore(
      buildsOf(
        { document: ["sidebar.css"], texts: { "sidebar.css": ":root { --gap: 1px; }" } },
        {
          document: ["sidebar.css"],
          texts: {
            "sidebar.css": `:root { --gap: 2px; --launcher-border: 0.01px solid gray; }
              @media ${NOVA} { :root { --launcher-border: none; } }`,
          },
        },
      ),
    );
    const root = (token: string) => `:root${unlessInline(token)}`;
    expect(
      declarationsOf(css).map((d) => `${d.layer} | ${d.selector} | ${d.prop}: ${d.value}`),
    ).toEqual([
      `yesterfox-cancel | ${root("--launcher-border")} | --launcher-border: inherit`,
      `yesterfox-fill-document-unlayered | ${root("--gap")} | --gap: 2px`,
      `yesterfox-fill-document-unlayered | ${root("--launcher-border")} | --launcher-border: 0.01px solid gray`,
      `yesterfox-document-unlayered | ${root("--gap")} | --gap: 1px`,
    ]);
    // Proton's replay is above the fill, and so wins where both declare a token.
    expect(layers).toEqual([
      "yesterfox-cancel",
      "yesterfox-fill-document-unlayered",
      "yesterfox-document-unlayered",
    ]);
    expect(report.filled.map((each) => each.declaration)).toEqual([
      "--gap: 2px",
      "--launcher-border: 0.01px solid gray",
    ]);
    expect(report.novaOnly).toEqual(["--launcher-border"]);
  });

  it("hands the target's own values back to a part left to Nova, not Proton's", () => {
    const { css } = deriveTokenRestore(
      buildsOf(
        { document: ["a.css"], texts: { "a.css": ":root { --gap: 1px; }" } },
        {
          document: ["a.css"],
          texts: { "a.css": `:root { --gap: 2px; } @media ${NOVA} { #bar { --gap: 3px; } }` },
        },
      ),
      { elementKinds: [], unprobedHosts: [], builtDifferently: [".view"] },
    );
    const apart = declarationsOf(css).filter((d) => d.layer?.startsWith("yesterfox-apart"));
    expect(apart.map((d) => `${d.layer} | ${d.selector} { ${d.prop}: ${d.value} }`)).toEqual([
      `yesterfox-apart-none | :root${unlessInline("--gap")} :is(.view) { --gap: initial }`,
      `yesterfox-apart-root-unlayered | :root${unlessInline("--gap")} :is(.view) { --gap: 2px }`,
      "yesterfox-apart-between-unlayered | #bar :is(.view) { --gap: 3px }",
    ]);
  });

  it("writes nothing for kinds of element the target's window did not hold, and lists it", () => {
    const { css, report } = deriveTokenRestore(
      buildsOf({
        document: ["a.css"],
        texts: {
          "a.css": `tab-group { --line: 1px; } @media ${NOVA} { tab-group, hbox { --line: 2px; } }`,
        },
      }),
      { elementKinds: ["hbox"], unprobedHosts: [], builtDifferently: [] },
    );
    expect(declarationsOf(css).map((d) => `${d.layer} | ${d.selector}`)).toEqual([
      "yesterfox-cancel | hbox",
    ]);
    expect(report.outOfReach.map((each) => each.selector)).toEqual(["tab-group"]);
  });
});
