import postcss from "postcss";
import { describe, expect, it } from "vitest";
import {
  assembleStylesheets,
  LAYERS_REVERSED,
  MARKER_PROPERTY,
  type RestorePart,
} from "../../src/restore/restore.ts";
import { declarationsOf } from "../helpers/sheets.ts";

const tokens = { layers: ["low", "high"], css: "@layer low { :root { --a: 1px !important; } }" };
const rules = { layers: ["rules"], css: "@layer rules { .tab { height: 36px !important; } }" };

/** What becomes of `userChrome.css` with these parts. */
function assembleChrome(chrome: readonly RestorePart[]) {
  const { userChrome, marker } = assembleStylesheets({ chrome, content: [] });
  return { css: userChrome, marker };
}

describe("assembleStylesheets", () => {
  it("declares the layers of all parts in order, earlier parts lowest", () => {
    const { css } = assembleChrome([tokens, rules]);
    const statement = postcss.parse(css).nodes.find((node) => node.type === "atrule");
    expect(statement?.toString()).toMatch(/^@layer low, high, rules, /);
  });

  it("ends with a marker that names the content and reads wrong if layer order is reversed", () => {
    const { css, marker } = assembleChrome([tokens]);
    const markers = declarationsOf(css).filter((d) => d.prop === MARKER_PROPERTY);
    expect(markers.map((d) => d.value)).toEqual([marker + LAYERS_REVERSED, marker]);
    expect(markers.every((d) => d.important && d.selector === ":root")).toBe(true);
    expect(declarationsOf(css).slice(-2)).toEqual(markers);
    const order =
      postcss
        .parse(css)
        .nodes.find((node) => node.type === "atrule")
        ?.toString() ?? "";
    expect(order.indexOf(markers[0]?.layer ?? "?")).toBeLessThan(
      order.indexOf(markers[1]?.layer ?? "?"),
    );
    expect(assembleChrome([tokens, rules]).marker).not.toBe(marker);
  });

  it("declares namespace prefixes ahead of everything else", () => {
    const part = { ...tokens, namespaces: { xul: "http://example.org/xul" } };
    const { css } = assembleChrome([part, rules]);
    const first = postcss.parse(css).nodes.find((node) => node.type !== "comment");
    expect(first?.toString()).toBe('@namespace xul url("http://example.org/xul")');
    const other = { ...rules, namespaces: { xul: "http://example.org/other" } };
    expect(() => assembleChrome([part, other])).toThrow(/namespace prefix xul/);
  });

  it("refuses rules that depend on the Nova pref", () => {
    const part = {
      layers: ["x"],
      css: '@media -moz-pref("browser.nova.enabled") { :root { --a: 1px; } }',
    };
    expect(() => assembleChrome([part])).toThrow(/Nova pref/);
  });

  it("refuses two parts that use the same layer", () => {
    expect(() => assembleChrome([tokens, { ...rules, layers: ["high"] }])).toThrow(
      /same cascade layer/,
    );
  });

  it("writes the content sheet apart, and names only userChrome.css in the marker", () => {
    const icons = { layers: [], namespaces: { svg: "http://example.org/svg" }, css: "svg|g { }" };
    const { userChrome, userContent, marker } = assembleStylesheets({
      chrome: [tokens],
      content: [icons],
    });
    expect(userChrome).not.toContain("svg|g");
    expect(userContent).not.toContain(MARKER_PROPERTY);
    const rules = postcss.parse(userContent).nodes.filter((node) => node.type !== "comment");
    expect(rules.map(String)).toEqual([
      '@namespace svg url("http://example.org/svg")',
      "svg|g { }",
    ]);
    // A download without the icons ships another userContent.css under the
    // same userChrome.css, and its marker must not name a file it lacks.
    const other = { ...icons, css: "svg|path { }" };
    expect(assembleStylesheets({ chrome: [tokens], content: [other] }).marker).toBe(marker);
    expect(assembleStylesheets({ chrome: [tokens], content: [] }).marker).toBe(marker);
  });

  it("writes a sheet without parts with no rules, naming the part not chosen", () => {
    const empty = assembleStylesheets({ chrome: [], content: [] });
    const rulesOf = (css: string) =>
      postcss
        .parse(css)
        .nodes.filter((node) => node.type !== "comment")
        .map(String);
    expect(rulesOf(empty.userContent)).toEqual([]);
    expect(empty.userContent).toContain('"Proton icons" was not chosen');
    expect(empty.userChrome).toContain('"Proton look" was not chosen');
    // userChrome.css keeps its marker and with it the canary of layer order.
    const markers = declarationsOf(empty.userChrome).filter((d) => d.prop === MARKER_PROPERTY);
    expect(markers.map((d) => d.value)).toEqual([empty.marker + LAYERS_REVERSED, empty.marker]);
    expect(
      rulesOf(empty.userChrome).filter((rule) => !rule.startsWith("@layer yesterfox-marker")),
    ).toEqual([]);
  });

  it("refuses rules that depend on the Nova pref in the content sheet as well", () => {
    const part = { layers: [], css: '@media -moz-pref("browser.nova.enabled") { g { } }' };
    expect(() => assembleStylesheets({ chrome: [], content: [part] })).toThrow(/Nova pref/);
  });
});
