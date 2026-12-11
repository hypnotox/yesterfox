import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { CHROME_PARTS, type ChromePartId } from "../../src/restore/choices.ts";
import {
  AREA_LAYER,
  assembleHead,
  assembleStylesheets,
  checkPartFiles,
  expectedMarkers,
  HEAD_MARKER,
  HEADER,
  joinSelection,
  LAYERS_REVERSED,
  MARKER_NAMES,
  MARKER_PROPERTY,
  type PartFile,
  partBody,
  partMarker,
} from "../../src/restore/restore.ts";
import { declarationsOf } from "../helpers/sheets.ts";

const XUL = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const tokens = {
  layers: ["tokens-low", "tokens-high"],
  namespaces: { xul: XUL },
  css: "@layer tokens-low {\n:root {\n  --a: 1px !important;\n}\n}\n@layer tokens-high {\n@media (prefers-contrast) {\n:root {\n  --a: 2px !important;\n}\n}\n}",
};
const properties = {
  layers: ["properties-cancel", "properties"],
  namespaces: { html: "http://www.w3.org/1999/xhtml" },
  css: '@-moz-document url("chrome://browser/content/browser.xhtml") {\n@layer properties {\n.tab {\n  height: 36px !important;\n}\n}\n}',
};
const areaRules = ":is(:root) {\n  --yesterfox-area: window !important;\n}\n";
const areaCss = (id: string) =>
  `@-moz-document url("chrome://browser/content/browser.xhtml") {\n@layer properties {\n.${id} {\n  height: 36px !important;\n}\n}\n}`;

const head = assembleHead([tokens, properties], areaRules);
const bodies = Object.fromEntries(
  CHROME_PARTS.map((id) => [id, partBody(id, id === "colours" ? tokens.css : areaCss(id))]),
) as Record<ChromePartId, PartFile>;
const files = {
  head: head.text,
  bodies: Object.fromEntries(CHROME_PARTS.map((id) => [id, bodies[id].text])) as Record<
    ChromePartId,
    string
  >,
};
const layerStatement = (css: string) =>
  postcss
    .parse(css)
    .nodes.find((node) => node.type === "atrule" && node.name === "layer" && !node.nodes)
    ?.toString() ?? "";

describe("assembleHead", () => {
  it("declares the whole restore's layers in its order, below the marker layers and above the area layer", () => {
    const whole = assembleStylesheets({ chrome: [tokens, properties], content: [] }).userChrome;
    expect(layerStatement(head.text)).toBe(
      layerStatement(whole).replace("@layer ", `@layer ${AREA_LAYER}, `),
    );
  });

  it("starts with the licence header and declares the namespaces the whole restore does", () => {
    const whole = assembleStylesheets({ chrome: [tokens, properties], content: [] }).userChrome;
    const namespaces = (css: string) =>
      postcss
        .parse(css)
        .nodes.filter((node) => node.type === "atrule" && node.name === "namespace")
        .map(String);
    expect(head.text.startsWith(HEADER)).toBe(true);
    expect(namespaces(head.text)).toEqual(namespaces(whole));
  });

  it("holds the area rules in the area layer and sets its marker in both marker layers", () => {
    expect(head.text).toContain(`@layer ${AREA_LAYER} {\n${areaRules}}\n`);
    const markers = declarationsOf(head.text).filter((d) => d.prop === HEAD_MARKER);
    expect(markers.map((d) => d.value)).toEqual([head.marker + LAYERS_REVERSED, head.marker]);
    expect(assembleHead([tokens], areaRules).marker).not.toBe(head.marker);
  });

  it("refuses the Nova pref", () => {
    expect(() =>
      assembleHead([tokens], ':root:where(:-moz-pref("browser.nova.enabled")) {}'),
    ).toThrow(/Nova pref/);
  });
});

describe("partBody", () => {
  it("ends the part's rules with its own marker, in the higher marker layer only", () => {
    const body = partBody("tabs", areaCss("tabs"));
    expect(body.text.startsWith(`${areaCss("tabs")}\n`)).toBe(true);
    const markers = declarationsOf(body.text).filter((d) => d.prop.startsWith("--"));
    expect(markers.map(({ prop, value }) => ({ prop, value }))).toEqual([
      { prop: partMarker("tabs"), value: body.marker },
    ]);
    expect(partBody("tabs", areaCss("other")).marker).not.toBe(body.marker);
  });
});

describe("joinSelection", () => {
  it("joins the head and the bodies chosen in their order, with each one's lines and markers", () => {
    const joined = joinSelection(head, { urlbar: bodies.urlbar, colours: bodies.colours });
    expect(joined.text).toBe(head.text + bodies.colours.text + bodies.urlbar.text);
    const lines = joined.text.split("\n");
    const slice = ([first, last]: readonly [number, number]) =>
      `${lines.slice(first - 1, last).join("\n")}\n`;
    expect(Object.keys(joined.ranges)).toEqual(["head", "colours", "urlbar"]);
    expect(slice(joined.ranges.head ?? [0, 0])).toBe(head.text);
    expect(slice(joined.ranges.colours ?? [0, 0])).toBe(bodies.colours.text);
    expect(slice(joined.ranges.urlbar ?? [0, 0])).toBe(bodies.urlbar.text);
    expect(joined.markers).toEqual({
      [HEAD_MARKER]: head.marker,
      [partMarker("colours")]: bodies.colours.marker,
      [partMarker("urlbar")]: bodies.urlbar.marker,
    });
  });

  it("refuses an area without the colours, and no part at all", () => {
    expect(() => joinSelection(head, { tabs: bodies.tabs })).toThrow(/need the colours/);
    expect(() => joinSelection(head, {})).toThrow(/at least one part/);
  });
});

describe("MARKER_NAMES", () => {
  it("names the whole restore's marker, the head's, and one per part of userChrome.css", () => {
    expect(MARKER_NAMES).toEqual([
      "--yesterfox-restore",
      "--yesterfox-head",
      "--yesterfox-part-colours",
      "--yesterfox-part-tabs",
      "--yesterfox-part-window",
      "--yesterfox-part-urlbar",
      "--yesterfox-part-sidebar",
      "--yesterfox-part-menus",
    ]);
  });
});

describe("expectedMarkers", () => {
  it("asks for the whole restore's marker, or for the markers of a joined selection", () => {
    expect(expectedMarkers(undefined)).toEqual({});
    expect(expectedMarkers({ dir: "x", marker: "yesterfox-1" })).toEqual({
      [MARKER_PROPERTY]: "yesterfox-1",
    });
    const { markers } = joinSelection(head, { colours: bodies.colours });
    expect(expectedMarkers({ dir: "x", marker: "colours", markers })).toBe(markers);
  });
});

describe("checkPartFiles", () => {
  const withBody = (id: ChromePartId, text: string) => ({
    ...files,
    bodies: { ...files.bodies, [id]: text },
  });
  const check = (changed: typeof files) => checkPartFiles(changed, tokens.css);

  it("accepts the files as written", () => {
    expect(check(files)).toEqual([]);
  });

  it("refuses anything but @-moz-document and @layer blocks at the top of a body", () => {
    for (const rule of [
      ".tab { color: red; }",
      "@media (prefers-contrast) { .tab { color: red; } }",
    ]) {
      expect(check(withBody("tabs", partBody("tabs", rule).text))).toEqual([
        expect.stringMatching(
          /^tabs\.userChrome\.css holds .* where only @-moz-document and @layer blocks may stand\.$/,
        ),
      ]);
    }
  });

  it("refuses what only the head may hold, anywhere in a body", () => {
    const inside = (rule: string) =>
      check(withBody("tabs", partBody("tabs", `@layer properties {\n${rule}\n}`).text));
    expect(inside('@namespace xul url("x");')).toContainEqual(
      expect.stringMatching(/holds @namespace, which only the head may/),
    );
    expect(inside('@import url("x.css");')).toContainEqual(
      expect.stringMatching(/holds @import, which only the head may/),
    );
    expect(inside('@charset "utf-8";')).toContainEqual(
      expect.stringMatching(/holds @charset, which only the head may/),
    );
    expect(inside("@layer properties;")).toContainEqual(
      expect.stringMatching(/holds the layer statement @layer properties, which only the head may/),
    );
  });

  it("refuses a layer the head does not declare", () => {
    expect(
      check(withBody("menus", partBody("menus", "@layer stray {\n.a { color: red; }\n}").text)),
    ).toEqual(["menus.userChrome.css uses the layer stray, which the head does not declare."]);
    expect(
      check(withBody("menus", partBody("menus", "@layer properties {\n@layer inner {\n}\n}").text)),
    ).toEqual([
      "menus.userChrome.css uses the layer properties.inner, which the head does not declare.",
    ]);
  });

  it("refuses the area and marker layers in a body, apart from its own marker", () => {
    for (const layer of [AREA_LAYER, "yesterfox-marker-low", "yesterfox-marker-high"]) {
      const rule = `@layer ${layer} {\n.a { color: red; }\n}`;
      expect(check(withBody("menus", partBody("menus", rule).text))).toEqual([
        `menus.userChrome.css uses the layer ${layer} outside its marker, which only the head may.`,
      ]);
    }
  });

  it("allows an area its own marker and refuses any other custom property", () => {
    expect(
      check(
        withBody("sidebar", partBody("sidebar", "@layer properties {\n.a { --x: 1px; }\n}").text),
      ),
    ).toEqual(["sidebar.userChrome.css declares the custom property --x."]);
    const stolen = `${files.bodies.sidebar}@layer yesterfox-marker-high {\n:root { ${partMarker("tabs")}: x !important; }\n}\n`;
    expect(check(withBody("sidebar", stolen))).toContainEqual(
      "sidebar.userChrome.css declares the custom property --yesterfox-part-tabs.",
    );
  });

  it("refuses a body without its own marker, or with a marker that does not name its rules", () => {
    expect(check(withBody("window", `${areaCss("window")}\n`))).toEqual([
      "window.userChrome.css does not end with its marker, --yesterfox-part-window.",
    ]);
    expect(check(withBody("window", partBody("tabs", areaCss("window")).text))).toContainEqual(
      "window.userChrome.css does not end with its marker, --yesterfox-part-window.",
    );
    const edited = files.bodies.window.replace("36px", "32px");
    expect(check(withBody("window", edited))).toEqual([
      "window.userChrome.css does not end with its marker, --yesterfox-part-window.",
    ]);
  });

  it("refuses colours that are not the whole restore's token part", () => {
    expect(checkPartFiles(files, `${tokens.css}\n`)).toEqual([
      "colours.userChrome.css does not hold the whole restore's token part.",
    ]);
  });

  it("refuses a file without a final newline, with a byte order mark, or with the Nova pref", () => {
    expect(check(withBody("urlbar", files.bodies.urlbar.trimEnd()))).toContainEqual(
      "urlbar.userChrome.css does not end with a newline.",
    );
    expect(check(withBody("urlbar", `\uFEFF${files.bodies.urlbar}`))).toContainEqual(
      "urlbar.userChrome.css starts with a byte order mark.",
    );
    const nova = `@-moz-document url("x") {\n@media -moz-pref("browser.nova.enabled") {\n}\n}`;
    const text = `${nova}\n${partBody("urlbar", areaCss("urlbar")).text.slice(areaCss("urlbar").length + 1)}`;
    expect(check(withBody("urlbar", text))).toContainEqual(
      "urlbar.userChrome.css mentions the Nova pref.",
    );
  });

  it("refuses a head without the area layer first and the marker layers last, or with another property", () => {
    const reordered = head.text
      .replace(`@layer ${AREA_LAYER}, `, "@layer ")
      .replace(";\n\n", `, ${AREA_LAYER};\n\n`);
    expect(check({ ...files, head: reordered })).toContainEqual(
      `head.userChrome.css does not declare the order of its layers once, with ${AREA_LAYER} first and yesterfox-marker-low, yesterfox-marker-high last.`,
    );
    const extra = head.text.replace(areaRules, `${areaRules}:root { --x: 1px; }\n`);
    expect(check({ ...files, head: extra })).toEqual([
      "head.userChrome.css declares the custom property --x.",
      "head.userChrome.css does not end with its marker.",
    ]);
  });
});
