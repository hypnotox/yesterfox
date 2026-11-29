import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { assembleStylesheet, LAYERS_REVERSED, MARKER_PROPERTY } from "../../src/restore/restore.ts";
import { declarationsOf } from "../helpers/sheets.ts";

const tokens = { layers: ["low", "high"], css: "@layer low { :root { --a: 1px !important; } }" };
const rules = { layers: ["rules"], css: "@layer rules { .tab { height: 36px !important; } }" };

describe("assembleStylesheet", () => {
  it("declares the layers of all parts in order, earlier parts lowest", () => {
    const { css } = assembleStylesheet([tokens, rules]);
    const statement = postcss.parse(css).nodes.find((node) => node.type === "atrule");
    expect(statement?.toString()).toMatch(/^@layer low, high, rules, /);
  });

  it("ends with a marker that names the content and reads wrong if layer order is reversed", () => {
    const { css, marker } = assembleStylesheet([tokens]);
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
    expect(assembleStylesheet([tokens, rules]).marker).not.toBe(marker);
  });

  it("declares namespace prefixes ahead of everything else", () => {
    const part = { ...tokens, namespaces: { xul: "http://example.org/xul" } };
    const { css } = assembleStylesheet([part, rules]);
    const first = postcss.parse(css).nodes.find((node) => node.type !== "comment");
    expect(first?.toString()).toBe('@namespace xul url("http://example.org/xul")');
    const other = { ...rules, namespaces: { xul: "http://example.org/other" } };
    expect(() => assembleStylesheet([part, other])).toThrow(/namespace prefix xul/);
  });

  it("refuses rules that depend on the Nova pref", () => {
    const part = {
      layers: ["x"],
      css: '@media -moz-pref("browser.nova.enabled") { :root { --a: 1px; } }',
    };
    expect(() => assembleStylesheet([part])).toThrow(/Nova pref/);
  });

  it("refuses two parts that use the same layer", () => {
    expect(() => assembleStylesheet([tokens, { ...rules, layers: ["high"] }])).toThrow(
      /same cascade layer/,
    );
  });
});
