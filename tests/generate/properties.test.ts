import postcss from "postcss";
import { describe, expect, it } from "vitest";
import type { AreaScope } from "../../src/generate/areas.ts";
import { derivePropertyRestore, type PropertyScope } from "../../src/generate/properties.ts";
import type { Tree } from "../../src/generate/sheets.ts";
import { buildsOf, nestedDeclarationsOf, type SheetSpec } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';
const CANCEL = "yesterfox-properties-cancel";
const DOCUMENT = "yesterfox-properties-document-unlayered";
const FILL = "yesterfox-fill-properties-document-unlayered";
const IN_DOCUMENT = ":where(:root, :root *)";

const sides = (name: string) => ["top", "right", "bottom", "left"].map((side) => `${name}-${side}`);
const own = (...names: string[]) => Object.fromEntries(names.map((name) => [name, [name]]));
const LONGHANDS: Record<string, string[]> = {
  ...own("color", "display", "content", "width", "height", "inline-size", "min-width", "opacity"),
  ...own(...sides("padding"), ...sides("margin"), "padding-inline-start", "padding-inline-end"),
  ...own("outline-color", "outline-style", "outline-width", "background-color"),
  padding: sides("padding"),
  margin: sides("margin"),
  "padding-inline": ["padding-inline-start", "padding-inline-end"],
  outline: ["outline-color", "outline-style", "outline-width"],
};

interface Probed {
  elementKinds?: string[];
  unprobedHosts?: string[];
  builtDifferently?: string[];
  longhandsDiffering?: string[];
}

/** Derives for a target from the reference build, by default the same build. */
const deriveFor = (
  reference: SheetSpec,
  target: SheetSpec,
  reservedColors: string[] = [],
  probed: Probed = {},
) =>
  derivePropertyRestore(buildsOf(reference, target, { longhands: LONGHANDS }), {
    documentUrl: "chrome://test/content/window.xhtml",
    elementKinds: [],
    unprobedHosts: [],
    builtDifferently: [],
    longhands: LONGHANDS,
    reservedColors,
    longhandsDiffering: [],
    ...probed,
  });
/** Derives with a build lined up with itself: what holds only with Nova is undone. */
const derive = (spec: SheetSpec, reservedColors: string[] = [], probed: Probed = {}) =>
  deriveFor(spec, spec, reservedColors, probed);
const fromDocument = (css: string, reservedColors: string[] = []) =>
  derive({ document: ["browser.css"], texts: { "browser.css": css } }, reservedColors);
/** The declarations as `layer | conditions | selector { declaration }`, without the elements they are among. */
const lines = (css: string) =>
  nestedDeclarationsOf(css).map(
    (d) => `${d.layer} | ${[...d.conditions, d.selector].join(" ")} { ${d.prop}: ${d.value} }`,
  );

describe("derivePropertyRestore", () => {
  it("undoes Nova's declaration and states again what Proton declares for those elements", () => {
    const { css, report } = fromDocument(`
      toolbar { padding: 4px; }
      #nav-bar { padding-inline: 8px; }
      @media ${NOVA} { #nav-bar { padding: 0; } }
    `);
    expect(lines(css)).toEqual([
      `${CANCEL} | #nav-bar& { padding: revert !important }`,
      `${DOCUMENT} | toolbar& { padding: 4px !important }`,
      `${DOCUMENT} | #nav-bar& { padding-inline: 8px !important }`,
    ]);
    expect(report).toMatchObject({ cancelling: 1, replayed: 2, unsupported: [], leftAlone: [] });
    expect(
      fromDocument(`.a, .b { color: red; } @media ${NOVA} { .a, .b { color: blue; } }`).report,
    ).toMatchObject({ cancelling: 2, replayed: 2 });
  });

  it("states Proton's declarations only for elements that Nova's rules are about, in the document", () => {
    const { css } = fromDocument(`
      toolbar { padding: 4px; }
      @media ${NOVA} { #nav-bar, .tab-content[selected] { padding: 0; } }
    `);
    const declarations = nestedDeclarationsOf(css);
    expect(declarations[0]?.among).toBe(IN_DOCUMENT);
    expect(declarations.at(-1)?.among).toBe(
      `:where(#nav-bar,\n.tab-content[selected])${IN_DOCUMENT}`,
    );
    expect(css.startsWith('@-moz-document url("chrome://test/content/window.xhtml") {')).toBe(true);
  });

  it("leaves out rules that cannot be about the same element, or are about other properties", () => {
    const { css } = fromDocument(`
      #urlbar { padding: 1px; }
      tab { padding: 2px; }
      toolbar { padding: 3px; margin: 4px; color: red; }
      .any { padding: 5px; }
      toolbar::before { padding: 6px; }
      @media ${NOVA} { toolbar#nav-bar { padding: 0; } }
    `);
    expect(lines(css).slice(1)).toEqual([
      `${DOCUMENT} | toolbar& { padding: 3px !important }`,
      `${DOCUMENT} | .any& { padding: 5px !important }`,
    ]);
  });

  it("treats a shorthand, its longhands, and their logical names as one thing", () => {
    const { css } = fromDocument(`
      .tab { padding-left: 1px; padding-inline-start: 2px; padding: 3px; margin: 4px; }
      @media ${NOVA} { .tab { padding-inline: 0; } }
    `);
    expect(lines(css).map((line) => line.split("{ ")[1])).toEqual([
      "padding-inline: revert !important }",
      "padding-left: 1px !important }",
      "padding-inline-start: 2px !important }",
      "padding: 3px !important }",
    ]);
  });

  it("gives elements that only Proton has a rule for the same replay, without undoing anything", () => {
    const { css, report } = fromDocument(`
      .tab { width: 10px; }
      @media not ${NOVA} { .tab-content { inline-size: 20px; } }
    `);
    expect(lines(css)).toEqual([
      `${DOCUMENT} | .tab& { width: 10px !important }`,
      `${DOCUMENT} | .tab-content& { inline-size: 20px !important }`,
    ]);
    expect(report.cancelling).toBe(0);
  });

  it("never mentions the Nova pref, and keeps every other condition as written", () => {
    const vertical = '-moz-pref("sidebar.verticalTabs")';
    const { css } = fromDocument(`
      @media ${NOVA} and (not ${vertical}) { .tab { color: red; } }
      @media (prefers-contrast) { @media not ${NOVA} { .tab { color: blue; } } }
      @supports (color: red) { @container (width > 1px) { .tab { color: green; } } }
    `);
    expect(css).not.toContain("browser.nova.enabled");
    expect(lines(css)).toEqual([
      `${CANCEL} | @media (not ${vertical}) .tab& { color: revert !important }`,
      `${DOCUMENT} | @media (prefers-contrast) .tab& { color: blue !important }`,
      `${DOCUMENT} | @supports (color: red) @container (width > 1px) .tab& { color: green !important }`,
    ]);
  });

  it("undoes a declaration that Nova applies always and Proton only under a condition", () => {
    const vertical = '-moz-pref("sidebar.verticalTabs")';
    const { css } = fromDocument(`@media ${vertical} or ${NOVA} { .tab { color: red; } }`);
    expect(lines(css)).toEqual([
      `${CANCEL} | .tab& { color: revert !important }`,
      `${DOCUMENT} | @media ${vertical} .tab& { color: red !important }`,
    ]);
  });

  it("follows a sheet imported only with Nova off, and undoes one imported only with Nova on", () => {
    const { css } = derive({
      document: ["browser.css"],
      texts: {
        "browser.css": `@import "view-nova.css" ${NOVA};\n@import "view-proton.css" not ${NOVA};`,
        "view-nova.css": ".row { display: grid; }",
        "view-proton.css": ".row { display: flex; }",
      },
    });
    expect(lines(css)).toEqual([
      `${CANCEL} | .row& { display: revert !important }`,
      `${DOCUMENT} | .row& { display: flex !important }`,
    ]);
  });

  it("leaves be what such a pair of sheets declares alike", () => {
    const { css, report } = derive({
      document: ["browser.css"],
      texts: {
        "browser.css": `@import "view-nova.css" ${NOVA};\n@import "view-proton.css" not ${NOVA};`,
        "view-nova.css": ".row { color: red; display: grid; } .row { color: red; }",
        "view-proton.css": ".row { color: red; display: flex; } .cell { color: red; }",
      },
    });
    expect(lines(css)).toEqual([
      `${CANCEL} | .row& { display: revert !important }`,
      `${CANCEL} | .row& { color: revert !important }`,
      `${DOCUMENT} | .row& { color: red !important }`,
      `${DOCUMENT} | .cell& { color: red !important }`,
      `${DOCUMENT} | .row& { display: flex !important }`,
    ]);
    expect(report.cancelling).toBe(2);
    const alone = derive({
      document: ["browser.css"],
      texts: {
        "browser.css": `@import "view-nova.css" ${NOVA};\n@import "view-proton.css" not ${NOVA};`,
        "view-nova.css": ".row { color: red; }",
        "view-proton.css": ".row { color: red; }",
      },
    });
    expect(lines(alone.css)).toEqual([]);
  });

  it("reaches only kinds of element that were there when the sheets were probed", () => {
    const { css } = derive(
      {
        document: ["browser.css"],
        shadow: { "moz-button": ["button.css"] },
        texts: {
          "browser.css": `.tab { color: red; } @media ${NOVA} { .tab { color: blue; } }`,
          "button.css": `:host { color: red; } @media ${NOVA} { :host { color: blue; } }`,
        },
      },
      [],
      {
        elementKinds: ["hbox", "tab"],
        unprobedHosts: ["sidebar-main"],
        builtDifferently: [".view"],
      },
    );
    const unslotted = ":where(:not(:is(sidebar-main) > *, :is(.view), :is(.view) *))";
    // A `.tab` may be a `moz-button`, so each rule is also stated among the other's elements.
    expect([...new Set(nestedDeclarationsOf(css).map((d) => d.among))]).toEqual([
      `${IN_DOCUMENT}:where(hbox, tab)${unslotted}`,
      `:where(*)${unslotted}`,
      `:where(.tab)${IN_DOCUMENT}:where(hbox, tab)${unslotted}`,
      `:where(:is(moz-button))${unslotted}`,
    ]);
  });

  it("writes nested rules out, and keeps pseudo-elements apart from elements", () => {
    const { css } = fromDocument(`
      .tab {
        &:hover { color: red; }
        > .icon::before { content: "a"; }
        @media ${NOVA} {
          :root[lwtheme] & { color: blue; }
          > .icon::before { content: "b"; }
        }
      }
      .icon { content: "c"; }
    `);
    expect(lines(css)).toEqual([
      `${CANCEL} | :root[lwtheme] .tab& { color: revert !important }`,
      `${CANCEL} | .tab > .icon&::before { content: revert !important }`,
      `${DOCUMENT} | .tab:hover& { color: red !important }`,
      `${DOCUMENT} | .tab > .icon&::before { content: "a" !important }`,
    ]);
    expect(nestedDeclarationsOf(css)[3]?.among).toBe(`:where(.tab > .icon)${IN_DOCUMENT}`);
  });

  it("leaves out a rule nested in a pseudo-element's rule, as Firefox does", () => {
    const { css } = fromDocument(`
      .tab::before { content: "a"; &:hover { content: "b"; } }
      @media ${NOVA} { .tab::before { content: "c"; &:hover { content: "d"; } } }
    `);
    expect(lines(css)).toEqual([
      `${CANCEL} | .tab&::before { content: revert !important }`,
      `${DOCUMENT} | .tab&::before { content: "a" !important }`,
    ]);
  });

  it("keeps Firefox's order of precedence: its layers, then unlayered rules, then important ones the other way round", () => {
    const { css, layers } = fromDocument(`
      @layer base, theme;
      .tab { opacity: 1; }
      @layer theme { .tab { opacity: 0.2; } .tab { opacity: 0.8 !important; } }
      @layer base { .tab { opacity: 0.3; } }
      .tab { opacity: 0.9 !important; }
      @media ${NOVA} { .tab { opacity: 0.5; } }
    `);
    expect(layers).toEqual([
      CANCEL,
      "yesterfox-properties-document-base",
      "yesterfox-properties-document-theme",
      DOCUMENT,
      "yesterfox-properties-important-document-unlayered",
      "yesterfox-properties-important-document-theme",
    ]);
    const layerOf = (value: string) =>
      nestedDeclarationsOf(css).find((d) => d.value === `${value} !important`)?.layer;
    expect(layerOf("0.3")).toBe("yesterfox-properties-document-base");
    expect(layerOf("0.8")).toBe("yesterfox-properties-important-document-theme");
    expect(layerOf("0.9")).toBe("yesterfox-properties-important-document-unlayered");
  });

  it("names a shadow tree's host from the outside, below the rules of the tree around it", () => {
    const { css, layers, report } = derive({
      document: ["browser.css"],
      shadow: { "moz-button": ["button.css"] },
      texts: {
        "browser.css": "moz-button { display: flex; }",
        "button.css": `
          :host { display: inline-block; }
          .label { display: block; }
          @media ${NOVA} { :host([type="icon"]) { display: grid; } .label { display: none; } }
        `,
      },
    });
    expect(lines(css)).toEqual([
      `${CANCEL} | :is(moz-button):is([type="icon"])& { display: revert !important }`,
      `yesterfox-properties-shadow-unlayered | :is(moz-button)& { display: inline-block !important }`,
      `${DOCUMENT} | moz-button&${IN_DOCUMENT} { display: flex !important }`,
    ]);
    expect(nestedDeclarationsOf(css).map((d) => d.among)).toEqual([
      ":where(*)",
      ':where(:is(moz-button):is([type="icon"]))',
      ':where(:is(moz-button):is([type="icon"]))',
    ]);
    expect(layers.indexOf("yesterfox-properties-shadow-unlayered")).toBeLessThan(
      layers.indexOf(DOCUMENT),
    );
    expect(report.unsupported.map((u) => u.selector)).toEqual([".label"]);
  });

  it("keeps out what a shadow tree's rules reach in ways that cannot be expressed", () => {
    const { css, report } = derive({
      document: ["browser.css"],
      shadow: { "moz-button": ["button.css"] },
      texts: {
        "browser.css": `
          .icon { margin: 1px; }
          moz-button { padding: 1px; }
          @media ${NOVA} { .icon { margin: 0; } moz-button { padding: 0; } }
        `,
        "button.css": "::slotted(img) { margin: 2px; } :host-context(panel) { padding: 2px; }",
      },
    });
    expect(nestedDeclarationsOf(css).map((d) => `${d.among} | ${d.selector}`)).toEqual([
      `${IN_DOCUMENT}:where(:not(:is(moz-button) > *)) | .icon&`,
      `${IN_DOCUMENT}:where(:not(:is(moz-button))) | moz-button&`,
      `:where(.icon)${IN_DOCUMENT}:where(:not(:is(moz-button) > *)) | .icon&`,
      `:where(moz-button)${IN_DOCUMENT}:where(:not(:is(moz-button))) | moz-button&`,
    ]);
    expect(report.leftAlone.map((left) => left.selector)).toEqual([
      "::slotted(img)",
      ":host-context(panel)",
    ]);
  });

  it("keeps the elements of a declaration it cannot state out of the replay", () => {
    const { css, report } = fromDocument(
      `
      :root { --mixed: color-mix(in srgb, -moz-headerbartext 50%, transparent); --tab-color: var(--mixed); --plain: red; }
      .tab { color: var(--tab-color); }
      .tab-label { color: var(--plain); }
      body { color: -moz-headerbartext; width: env(-moz-gtk-csd-titlebar-radius); }
      .icon { width: calc(2 * env(hairline)); }
      @media ${NOVA} { .tab-label { color: blue; width: 0; } }
    `,
      ["-moz-headerbartext"],
    );
    const except = (selector: string) => `:where(:not(${selector}))`;
    expect(
      nestedDeclarationsOf(css).map((d) => `${d.among} | ${d.selector} { ${d.prop}: ${d.value} }`),
    ).toEqual([
      `${IN_DOCUMENT}${except(".tab")} | .tab-label& { color: revert !important }`,
      `${IN_DOCUMENT}${except("body")} | .tab-label& { width: revert !important }`,
      `:where(.tab-label)${IN_DOCUMENT}${except(".tab")} | .tab-label& { color: var(--plain) !important }`,
      `:where(.tab-label)${IN_DOCUMENT}${except(".tab")} | body& { color: -moz-headerbartext !important }`,
      `:where(.tab-label)${IN_DOCUMENT}${except("body")} | .icon& { width: calc(2 * 1.0px) !important }`,
    ]);
    expect(report.leftAlone.map((left) => left.declaration)).toEqual([
      "color: var(--tab-color)",
      "width: env(-moz-gtk-csd-titlebar-radius)",
    ]);
    expect(report.substituted.map((changed) => changed.selector)).toEqual([".icon"]);
    expect(report.queried).toEqual([]);
  });

  it("states a declaration that takes a possibly reserved colour once more for each such colour, under a query", () => {
    const { css, report } = fromDocument(
      `
      :root { --toolbox-color: -moz-headerbartext; --tab-color: var(--toolbox-color); }
      :root[lwtheme] { --toolbox-color: var(--lwt-text-color, currentColor); }
      @media (forced-colors) { :root { --toolbox-color: -moz-headerbar; } }
      .tab { color: var(--tab-color); }
      #bar > .tab { outline: 1px solid var(--tab-color); }
      @media ${NOVA} { .tab { color: blue; outline-color: red; } }
    `,
      ["-moz-headerbar", "-moz-headerbartext"],
    );
    // The root element has no parent to ask, so it is kept out if the rule could be about it.
    const among = `:where(.tab)${IN_DOCUMENT}:where(:not(.tab:root))`;
    expect(
      nestedDeclarationsOf(css)
        .filter((d) => d.layer === DOCUMENT)
        .map((d) => `${d.conditions.join(" ")} | ${d.selector} { ${d.prop}: ${d.value} }`),
    ).toEqual([
      " | .tab& { color: var(--tab-color) !important }",
      "@container style(--tab-color: -moz-headerbar) | .tab& { color: -moz-headerbar !important }",
      "@container style(--tab-color: -moz-headerbartext) | .tab& { color: -moz-headerbartext !important }",
      " | #bar > .tab& { outline: 1px solid var(--tab-color) !important }",
      "@container style(--tab-color: -moz-headerbar) | #bar > .tab& { outline: 1px solid -moz-headerbar !important }",
      "@container style(--tab-color: -moz-headerbartext) | #bar > .tab& { outline: 1px solid -moz-headerbartext !important }",
    ]);
    expect(
      nestedDeclarationsOf(css).find((d) => d.prop === "color" && d.layer === DOCUMENT)?.among,
    ).toBe(among);
    // A selector with a combinator is about an element that has a parent.
    expect(nestedDeclarationsOf(css).find((d) => d.prop === "outline")?.among).toBe(
      `:where(.tab)${IN_DOCUMENT}`,
    );
    expect(report.leftAlone).toEqual([]);
    expect(report.queried.map((each) => each.declaration)).toEqual([
      "color: var(--tab-color)",
      "outline: 1px solid var(--tab-color)",
    ]);
  });

  it("keeps out the elements that declare such a token themselves, whose value need not be their parent's", () => {
    const { css } = fromDocument(
      `
      :root { --bar-color: -moz-headerbar; }
      .mini { --bar-color: white; }
      #bar { background-color: var(--bar-color); }
      @media ${NOVA} { #bar { background-color: blue; } }
    `,
      ["-moz-headerbar"],
    );
    expect(nestedDeclarationsOf(css).map((d) => d.among)).toEqual([
      `${IN_DOCUMENT}:where(:not(.mini, #bar:root))`,
      `:where(#bar)${IN_DOCUMENT}:where(:not(.mini, #bar:root))`,
      `:where(#bar)${IN_DOCUMENT}:where(:not(.mini, #bar:root))`,
    ]);
  });

  it("does not trust a token whose value it cannot account for", () => {
    const reserved = ["-moz-headerbar"];
    const rule = `#a { background-color: var(--t); } @media ${NOVA} { #a { background-color: blue; } }`;
    const leftAlone = (css: string, spec = {}) =>
      derive(
        { document: ["browser.css"], texts: { "browser.css": `${css} ${rule}` }, ...spec },
        reserved,
      ).report.leftAlone.map((left) => left.selector);
    // A cycle, a fallback, and a declaration outside any rule that was read.
    expect(
      leftAlone(":root { --t: var(--u); --u: var(--t); } .x { --u: -moz-headerbar; }"),
    ).toEqual(["#a"]);
    expect(leftAlone(":root { --s: -moz-headerbar; --t: var(--s, var(--r)); }")).toEqual(["#a"]);
    expect(
      leftAlone(":root { --t: var(--s); } @keyframes k { from { --s: -moz-headerbar; } }"),
    ).toEqual(["#a"]);
    // A declaration on elements that a user stylesheet cannot name.
    expect(
      leftAlone(":root { --t: -moz-headerbar; }", {
        shadow: { "moz-button": ["button.css"] },
        texts: {
          "browser.css": `:root { --t: -moz-headerbar; } ${rule}`,
          "button.css": ".label { --t: white; }",
        },
      }),
    ).toEqual(["#a"]);
    expect(leftAlone(":root { --t: -moz-headerbar; }")).toEqual([]);
  });

  it("keeps out a pseudo-element that declares the token, and the root element only for rules about elements", () => {
    const { css, report } = fromDocument(
      `
      :root { --t: -moz-headerbar; }
      #a::before, :root::before, #other { --t: white; }
      #a, #a::before, *::selection { background-color: var(--t); }
      @media ${NOVA} { #a, #a::before, *::selection { background-color: blue; } }
    `,
      ["-moz-headerbar"],
    );
    // #other cannot be the element that the queried rules are about.
    expect(report.keptOutForQueries).toEqual(["#a::before", "#a:root", ":root::before"]);
    const among = (pseudo: string) =>
      nestedDeclarationsOf(css).find(
        (d) => d.selector.endsWith(`&${pseudo}`) && d.layer === DOCUMENT,
      )?.among;
    expect(among("")).toContain(":where(:not(#a:root))");
    expect(among("::before")).toContain(":where(:not(#a, :root))");
    expect(among("::selection")).not.toContain(":not(");
  });

  it("leaves alone what a query cannot stand in for", () => {
    const { report } = fromDocument(
      `
      :root { --bar-color: -moz-headerbar; --mixed: color-mix(in srgb, var(--bar-color) 50%, white); --other: red; }
      #a { background-color: var(--mixed); }
      #b { outline: 1px solid var(--bar-color, red); }
      #c { background-color: color-mix(in srgb, var(--bar-color) 50%, var(--other)); }
      #d { background-color: var(--bar-color); }
      @media ${NOVA} { #a, #b, #c, #d { background-color: blue; outline-color: red; } }
    `,
      ["-moz-headerbar"],
    );
    expect(report.leftAlone.map((left) => left.selector)).toEqual(["#a", "#c", "#b"]);
    expect(report.queried.map((each) => each.selector)).toEqual(["#d"]);
  });

  it("ignores properties the build does not know and declarations outside rules", () => {
    const { css } = fromDocument(`
      @font-face { font-family: x; }
      @keyframes spin { to { opacity: 0; } }
      .tab { -webkit-unknown: 1; --token: 2px; }
      @media ${NOVA} { .tab { -webkit-unknown: 2; --token: 3px; } }
    `);
    expect(lines(css)).toEqual([]);
  });

  it("refuses what it does not model", () => {
    expect(() => fromDocument(`@scope (.a) { @media ${NOVA} { .tab { color: red; } } }`)).toThrow(
      /inside @scope/,
    );
    expect(() =>
      fromDocument(`@scope (.a) { .tab { color: red; } } @media ${NOVA} { .tab { color: blue; } }`),
    ).toThrow(/inside @scope/);
    expect(() => fromDocument(`@layer a { @layer b { .tab { color: red; } } }`)).toThrow(
      /Nested or unnamed cascade layers/,
    );
    expect(() =>
      fromDocument(`@media not ${NOVA} { .tab { width: env(titlebar-area-width); } }`),
    ).toThrow(/cannot be stated/);
  });

  it("states what the target itself declares on an element it undoes beneath Proton's replay, so that Proton wins", () => {
    const sidebar = {
      document: ["sidebar.css"],
      texts: {
        "sidebar.css": `
          #box { padding-left: 0px; }
          @media not ${NOVA} { #panel { padding-left: 2px; } }
          @media ${NOVA} { #box, #panel { padding-inline-start: 0; } }`,
      },
    };
    const { css, layers, report } = deriveFor(sidebar, {
      document: ["sidebar.css"],
      texts: {
        "sidebar.css": `
          #hidden ~ #box { padding-inline-start: 8px; }
          #box { padding-left: 0px; }
          #panel { padding-inline-start: 4px; }
          #other { padding-inline-start: 6px; }
          @media ${NOVA} { #box, #panel { padding-inline-start: 0; } }`,
      },
    });
    expect(lines(css)).toEqual([
      `${CANCEL} | #box& { padding-inline-start: revert !important }`,
      `${CANCEL} | #panel& { padding-inline-start: revert !important }`,
      `${FILL} | #hidden ~ #box& { padding-inline-start: 8px !important }`,
      `${FILL} | #panel& { padding-inline-start: 4px !important }`,
      `${DOCUMENT} | #box& { padding-left: 0px !important }`,
      `${DOCUMENT} | #panel& { padding-left: 2px !important }`,
    ]);
    // Among a user stylesheet's important declarations a later layer wins.
    expect(layers).toEqual([CANCEL, FILL, DOCUMENT]);
    expect(report.filled.map((each) => each.selector)).toEqual(["#hidden ~ #box", "#panel"]);
  });

  it("fills only elements whose declarations are undone, not those Proton's own rules are for", () => {
    const { css, report } = deriveFor(
      {
        document: ["a.css"],
        texts: { "a.css": `.a { color: red; } @media not ${NOVA} { .b { color: blue; } }` },
      },
      { document: ["a.css"], texts: { "a.css": ".a { color: green; } .b { color: olive; }" } },
    );
    // Proton's changed and lost declarations are stated over the target's;
    // nothing is undone, so nothing is filled.
    expect(lines(css)).toEqual([
      `${DOCUMENT} | .a& { color: red !important }`,
      `${DOCUMENT} | .b& { color: blue !important }`,
    ]);
    expect(report).toMatchObject({ cancelling: 0, filled: [] });
  });

  it("keeps the elements of a fill it cannot state out, and states a changed Proton declaration it can", () => {
    const { css, report } = deriveFor(
      { document: ["a.css"], texts: { "a.css": `@media ${NOVA} { #bar { width: 0; } }` } },
      {
        document: ["a.css"],
        texts: {
          "a.css": `#bar { width: env(-moz-gtk-csd-titlebar-radius); }
            @media ${NOVA} { #bar { width: 0; } }`,
        },
      },
    );
    expect(nestedDeclarationsOf(css).map((d) => `${d.among} | ${d.selector}`)).toEqual([
      `${IN_DOCUMENT}:where(:not(#bar)) | #bar&`,
    ]);
    expect(report.leftAlone.map((each) => each.declaration)).toEqual([
      "width: env(-moz-gtk-csd-titlebar-radius)",
    ]);
    // Proton's own declaration that changed in the target is no reason to refuse.
    const drift = deriveFor(
      {
        document: ["a.css"],
        texts: { "a.css": `#bar { width: env(-moz-gtk-csd-titlebar-radius); }` },
      },
      { document: ["a.css"], texts: { "a.css": `#bar { width: 1px; }` } },
    );
    expect(drift.report.leftAlone.map((each) => each.selector)).toEqual(["#bar"]);
    expect(lines(drift.css)).toEqual([]);
  });

  it("writes nothing for kinds of element the target's window did not hold, and lists it", () => {
    const sheet = {
      document: ["a.css"],
      texts: {
        "a.css": `footer-gone { color: red; } .any { color: blue; }
          @media ${NOVA} { footer-gone { color: green; } footer-gone, .any { color: green; } }`,
      },
    };
    const { css, report } = derive(sheet, [], { elementKinds: ["hbox", "footer-new"] });
    expect(lines(css)).toEqual([
      `${CANCEL} | .any& { color: revert !important }`,
      `${DOCUMENT} | .any& { color: blue !important }`,
    ]);
    // A rule with a selector in reach is written for that selector alone.
    expect(report.outOfReach.map((each) => `${each.selector} ${each.declaration}`)).toEqual([
      "footer-gone color: green",
      "footer-gone color: red",
    ]);
  });

  it("refuses to state a property whose longhands differ between the builds", () => {
    const sheet = {
      document: ["a.css"],
      texts: { "a.css": `.a { padding: 1px; } @media ${NOVA} { .a { padding: 0; } }` },
    };
    expect(() => derive(sheet, [], { longhandsDiffering: ["padding"] })).toThrow(
      /longhands of padding differ/,
    );
    // One that is not stated is no reason to refuse.
    expect(derive(sheet, [], { longhandsDiffering: ["margin"] }).report.cancelling).toBe(1);
  });

  it("reads what a token may hold in both builds", () => {
    const rule = `#a { background-color: var(--t); } @media ${NOVA} { #a { background-color: blue; } }`;
    const reference = {
      document: ["a.css"],
      texts: { "a.css": `:root { --t: -moz-headerbar; } ${rule}` },
    };
    const target = {
      document: ["a.css"],
      texts: {
        "a.css": `:root { --t: color-mix(in srgb, -moz-headerbar 50%, white); } ${rule}`,
      },
    };
    const reserved = ["-moz-headerbar"];
    expect(deriveFor(reference, reference, reserved).report.queried).toHaveLength(1);
    // In the target the token holds the colour inside a function, which a query cannot stand in for.
    const { report } = deriveFor(reference, target, reserved);
    expect(report.queried).toEqual([]);
    expect(report.leftAlone.map((each) => each.selector)).toEqual(["#a"]);
  });
});

describe("derivePropertyRestore held to an area", () => {
  // Nova's rules of the document and of a shadow tree, whose host is in the document.
  const SPEC: SheetSpec = {
    document: ["browser.css"],
    shadow: { "moz-button": ["button.css"] },
    texts: {
      "browser.css": `
        #nav-bar { padding: 4px; }
        moz-button { padding: 1px; }
        @media ${NOVA} { #nav-bar { padding: 0; } moz-button { padding: 0; } }
      `,
      "button.css": `:host { display: inline-block; } @media ${NOVA} { :host { display: grid; } }`,
    },
  };
  const PROBED: Probed = { elementKinds: ["toolbar", "moz-button"], builtDifferently: [".view"] };
  const AREA: AreaScope = { id: "tabs", inArea: "#in-area", gate: "style(--area: tabs)" };
  const whole = derive(SPEC, [], PROBED);
  const scoped = (scope: PropertyScope) =>
    derivePropertyRestore(
      buildsOf(SPEC, SPEC, { longhands: LONGHANDS }),
      {
        documentUrl: "chrome://test/content/window.xhtml",
        unprobedHosts: [],
        longhands: LONGHANDS,
        reservedColors: [],
        longhandsDiffering: [],
        elementKinds: PROBED.elementKinds ?? [],
        builtDifferently: PROBED.builtDifferently ?? [],
      },
      scope,
    );
  const keepAll = { keepSubject: () => true, gateSubject: () => false };
  /** The declarations with their layer, conditions and own selector, without the rule that holds them. */
  const declared = (css: string) =>
    nestedDeclarationsOf(css).map(
      (d) => `${d.layer} | ${[...d.conditions, d.selector].join(" ")} { ${d.prop}: ${d.value} }`,
    );
  /** The CSS without the blocks held to the area's elements inside shadow trees. */
  const ungated = (css: string) => {
    const root = postcss.parse(css);
    root.walkAtRules("container", (rule) => {
      if (rule.params === AREA.gate) rule.parent?.remove();
    });
    return root.toString();
  };

  it("is the whole part without a scope, or with one that keeps everything and holds to no area", () => {
    expect(whole.css).toContain(":is(moz-button)&");
    expect(scoped({}).css).toBe(whole.css);
    expect(scoped(keepAll).css).toBe(whole.css);
  });

  it("holds every rule to the area, and is the whole part with that taken out again", () => {
    const { css } = scoped({ ...keepAll, area: AREA });
    // The document's own rules start with the elements they are among; a
    // shadow tree's rules among the document's elements end with the area.
    // Either way the area is held to the document's elements, so that it
    // does not reach an element like one of its roots inside a shadow tree.
    const held = `${IN_DOCUMENT}:where(${AREA.inArea})`;
    const parents = [...new Set(nestedDeclarationsOf(css).map((d) => d.among))];
    expect(parents.length).toBeGreaterThan(0);
    for (const parent of parents) expect(parent).toContain(held);
    const stripped = css.replaceAll(`${held} {\n`, " {\n").replaceAll(held, IN_DOCUMENT);
    expect(stripped).toBe(whole.css);
  });

  it("leaves out the subjects it does not keep, and nothing else", () => {
    const { css } = scoped({
      ...keepAll,
      area: AREA,
      keepSubject: (_, base) => base !== "#nav-bar",
    });
    expect(css).not.toContain("#nav-bar&");
    expect(declared(css)).toEqual(
      declared(whole.css).filter((line) => !line.includes("#nav-bar&")),
    );
    // A subject left out is someone else's, not out of reach.
    expect(scoped({ keepSubject: () => false }).report.outOfReach).toEqual([]);
  });

  it("fills the subjects it keeps as the whole part does, also where the undone subject that makes the fill is not kept", () => {
    // Nova's `#x` is undone, so the target's `.f` is a fill; Proton's lost
    // `#y` may be the same element as `.f`, so the fill is stated there too.
    const reference: SheetSpec = {
      document: ["a.css"],
      texts: {
        "a.css": `@media not ${NOVA} { #y { color: blue; } } @media ${NOVA} { #x { color: black; } }`,
      },
    };
    const target: SheetSpec = {
      document: ["a.css"],
      texts: { "a.css": `.f { color: green; } @media ${NOVA} { #x { color: black; } }` },
    };
    const restore = (scope: PropertyScope) =>
      derivePropertyRestore(
        buildsOf(reference, target, { longhands: LONGHANDS }),
        {
          documentUrl: "chrome://test/content/window.xhtml",
          elementKinds: [],
          unprobedHosts: [],
          builtDifferently: [],
          longhands: LONGHANDS,
          reservedColors: [],
          longhandsDiffering: [],
        },
        scope,
      );
    const all = restore({});
    expect(lines(all.css)).toContain(`${FILL} | .f& { color: green !important }`);
    const withoutX = restore({ ...keepAll, keepSubject: (_, base) => base !== "#x" });
    expect(declared(withoutX.css)).toEqual(
      declared(all.css).filter((line) => !line.includes("#x&")),
    );
    expect(nestedDeclarationsOf(withoutX.css).find((d) => d.selector === ".f&")?.among).toBe(
      `:where(#y)${IN_DOCUMENT}`,
    );
  });

  it("writes a shadow tree's rules for elements of shadow trees under the area's query only where it is asked to", () => {
    const asked: [Tree, string][] = [];
    const gated = scoped({
      ...keepAll,
      area: AREA,
      gateSubject: (tree, base) => {
        asked.push([tree, base]);
        return true;
      },
    }).css;
    expect(asked.length).toBeGreaterThan(0);
    for (const [tree, base] of asked)
      expect([tree, base]).toEqual([{ hosts: ["moz-button"] }, ":is(moz-button)"]);
    const queried = postcss.parse(gated).nodes.flatMap((node) => {
      const found: string[] = [];
      if (node.type === "atrule") {
        node.walkAtRules("container", (rule) => {
          if (rule.params === AREA.gate) found.push(rule.toString());
        });
      }
      return found;
    });
    expect(queried.length).toBeGreaterThan(0);
    for (const block of queried) {
      expect(block).toContain(`:where(:not(${IN_DOCUMENT.slice(":where(".length, -1)})) {`);
      expect(block).toContain(":is(moz-button)&");
    }
    expect(ungated(gated)).toBe(scoped({ ...keepAll, area: AREA }).css);
    expect(scoped({ ...keepAll, area: AREA }).css).not.toContain("@container");
  });
});
