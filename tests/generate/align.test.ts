import { describe, expect, it } from "vitest";
import { alignBuilds, isProtonLost, type Standing } from "../../src/generate/align.ts";
import { type Declared, readDeclarations } from "../../src/generate/declarations.ts";
import { occurrencesOf } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';
const MOVED = "chrome://global/skin/media/audio.svg";
const MOVED_TO = "resource://content-accessible/media/audio.svg";

/** Every declaration of a build whose document loads the given sheets, by short name. */
function build(texts: Record<string, string>): Declared[] {
  return readDeclarations(occurrencesOf({ document: Object.keys(texts), texts }), () => true)
    .declared;
}

/** Each declaration with a standing, as `selector prop: value`, by standing. */
function byStanding(standing: ReadonlyMap<Declared, Standing>): Record<string, string[]> {
  const grouped = Map.groupBy(standing, ([, found]) => found);
  return Object.fromEntries(
    [...grouped].map(([found, all]) => [
      found,
      all.map(([each]) => `${each.selector} ${each.prop}: ${each.value}`),
    ]),
  );
}

describe("alignBuilds", () => {
  it("leaves be what both builds declare alike and undoes what holds only with Nova", () => {
    const reference = build({
      "a.css": `.a { color: red; }
        @media ${NOVA} { .a { margin: 1px; } }
        @media not ${NOVA} { .a { margin: 2px; } }`,
    });
    const target = build({
      "a.css": `.a { color: red; }
        @media ${NOVA} { .a { margin: 3px; } .b { padding: 1px; } }
        @media not ${NOVA} { .a { margin: 2px; } }`,
    });
    const { standing, undo, base } = alignBuilds(reference, target, new Map());
    expect(byStanding(standing)).toEqual({
      kept: [".a color: red"],
      novaBlock: [".a margin: 3px", ".b padding: 1px"],
      protonKept: [".a color: red"],
      protonOnly161: [".a margin: 2px"],
    });
    expect(undo.map((each) => each.value)).toEqual(["3px", "1px"]);
    expect(base).toEqual([]);
  });

  it("tells a declaration Nova moved out of its block, or changed beside it, from the target's own", () => {
    const reference = build({
      "a.css": `.a { color: blue; }
        @media ${NOVA} { .a { margin: 1px; } }
        @media not ${NOVA} { .a { padding: 2px; } }`,
      "b.css": ".b { color: green; }",
    });
    const target = build({
      "a.css": ".a { color: blue; margin: 1px; padding: 5px; width: 3px; }",
      "b.css": ".b { color: olive; }",
    });
    const { standing, undo, base } = alignBuilds(reference, target, new Map());
    expect(byStanding(standing)).toEqual({
      kept: [".a color: blue"],
      movedOut: [".a margin: 1px"],
      changedBeside: [".a padding: 5px"],
      base: [".a width: 3px", ".b color: olive"],
      protonKept: [".a color: blue"],
      protonOnly161: [".a padding: 2px"],
      baseDrift: [".b color: green"],
    });
    expect(undo.map((each) => each.prop)).toEqual(["margin", "padding"]);
    expect(base.map((each) => each.prop)).toEqual(["width", "color"]);
  });

  it("pairs a declaration that moved to another sheet, and one sheet's pair imported by the pref", () => {
    const reference = build({
      "view-proton.css": `@media not ${NOVA} { .row { color: red; } }`,
      "view-nova.css": `@media ${NOVA} { .row { color: red; } }`,
      "old.css": ".x { color: red; }",
    });
    const target = build({
      "view-proton.css": `@media not ${NOVA} { .row { color: red; } }`,
      "view-nova.css": `@media ${NOVA} { .row { color: red; } }`,
      "new.css": ".x { color: red; }",
    });
    const { standing, undo } = alignBuilds(reference, target, new Map());
    expect(byStanding(standing)).toEqual({
      kept: [".row color: red", ".x color: red"],
      protonKept: [".row color: red", ".x color: red"],
    });
    expect(undo).toEqual([]);
  });

  it("pairs a declaration with the one in its own sheet before one elsewhere", () => {
    const reference = build({ "a.css": ".x { color: red; }", "b.css": ".x { color: red; }" });
    const target = build({ "b.css": ".x { color: red; }" });
    const { proton, standing } = alignBuilds(reference, target, new Map());
    expect(proton.map((each) => [each.occurrence.url.slice(-5), standing.get(each)])).toEqual([
      ["a.css", "baseDrift"],
      ["b.css", "protonKept"],
    ]);
  });

  it("does not pair a declaration of the document with one of a shadow tree", () => {
    const sheets = { texts: { "a.css": ".x { color: red; }" } };
    const reference = readDeclarations(
      occurrencesOf({ ...sheets, document: ["a.css"] }),
      () => true,
    ).declared;
    const target = readDeclarations(
      occurrencesOf({ ...sheets, shadow: { "moz-x": ["a.css"] } }),
      () => true,
    ).declared;
    const { standing } = alignBuilds(reference, target, new Map());
    expect([...standing.values()]).toEqual(["base", "baseDrift"]);
  });

  it("reads an icon the target moved as the target's, and states Proton's with the target's URL", () => {
    const reference = build({
      "a.css": `.mute { list-style-image: url("${MOVED}"); }
        @media not ${NOVA} { .play { list-style-image: url(${MOVED}); } }`,
    });
    const target = build({ "a.css": `.mute { list-style-image: url("${MOVED_TO}"); }` });
    const aliased = alignBuilds(reference, target, new Map([[MOVED, MOVED_TO]]));
    expect(byStanding(aliased.standing)).toEqual({
      kept: [`.mute list-style-image: url("${MOVED_TO}")`],
      protonKept: [`.mute list-style-image: url("${MOVED_TO}")`],
      protonOnly161: [`.play list-style-image: url(${MOVED_TO})`],
    });

    const unaliased = alignBuilds(reference, target, new Map());
    expect(byStanding(unaliased.standing)).toMatchObject({
      base: [`.mute list-style-image: url("${MOVED_TO}")`],
      baseDrift: [`.mute list-style-image: url("${MOVED}")`],
    });
  });

  it("finds nothing of the target's own and nothing lost but Proton's own when a build is aligned with itself", () => {
    const reference = build({
      "a.css": `.a { color: red; }
        @media ${NOVA} { .a { margin: 1px; } .b { color: red; } }
        @media not ${NOVA} { .a { margin: 2px; } }
        @media (prefers-contrast) or ${NOVA} { .c { color: red; } }
        .b { color: red; }`,
      "b.css": `@media not ${NOVA} { .d { color: red; } }`,
      "c.css": `@media ${NOVA} { .d { color: red; } }`,
    });
    const { standing } = alignBuilds(reference, reference, new Map());
    const found = new Set(standing.values());
    expect([...found].sort()).toEqual(["kept", "novaBlock", "protonKept", "protonOnly161"]);
    for (const [each, standingOf] of standing) {
      if (isProtonLost(standingOf)) expect(each.sides.depends).toBe(true);
    }
  });
});
