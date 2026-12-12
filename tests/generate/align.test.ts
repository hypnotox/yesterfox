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

  it("undoes what the target has of its own on what Proton's window has, marked as Nova's or not", () => {
    const reference = build({
      "a.css": `:root { --gap: 4px; }
        .old { padding-block-end: 2px; }`,
    });
    const target = build({
      "a.css": `:root { --gap: 6px; --new-gap: 6px; }
        .old { padding-inline-start: 0; }
        .new { padding: 3px; }
        .old::before { content: ""; }
        .old, .new { color: red; }`,
    });
    // Proton's window has .old, and so its ::before, and the root, not .new.
    // The root's new token stays, since Proton has none of that name for it
    // to change, and a rule about both elements is undone on .old alone.
    const tree = JSON.stringify("document");
    const protonHas = new Set([":root", ".old"].map((base) => `${tree}\n${base}`));
    const { standing, undo, base } = alignBuilds(reference, target, new Map(), protonHas);
    expect(byStanding(standing)).toEqual({
      unmarked: [
        ":root --gap: 6px",
        ".old padding-inline-start: 0",
        '.old::before content: ""',
        ".old, .new color: red",
      ],
      base: [":root --new-gap: 6px", ".new padding: 3px", ".old, .new color: red"],
      baseDrift: [":root --gap: 4px", ".old padding-block-end: 2px"],
    });
    const bases = (all: readonly Declared[]) =>
      all.map((each) => each.subjects.map((subject) => subject.base).join(", "));
    expect(undo.map((each) => each.prop)).toEqual([
      "--gap",
      "padding-inline-start",
      "content",
      "color",
    ]);
    expect(bases(undo)).toEqual([":root", ".old", ".old", ".old"]);
    expect(bases(base)).toEqual([":root", ".new", ".new"]);
    // Without knowing Proton's window, everything of the target's own is base.
    expect(alignBuilds(reference, target, new Map()).undo).toEqual([]);
  });

  it("leaves be a declaration of the target's own that does what 161 does by script", () => {
    const target = build({
      "a.css": `#sidebar-container[hidden] ~ #sidebar-box { padding-inline-start: 8px; color: red; }`,
    });
    const tree = JSON.stringify("document");
    const protonHas = new Set([`${tree}\n#sidebar-container[hidden] ~ #sidebar-box`]);
    const { standing } = alignBuilds(build({ "a.css": "" }), target, new Map(), protonHas);
    expect(byStanding(standing)).toEqual({
      unmarked: ["#sidebar-container[hidden] ~ #sidebar-box color: red"],
      base: ["#sidebar-container[hidden] ~ #sidebar-box padding-inline-start: 8px"],
    });
  });

  it("tells a declaration Nova moved out of its block from the target's own", () => {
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
    // A value changed beside Nova's block is the target's own: Proton's
    // declaration there has no twin, so it is stated again over it.
    expect(byStanding(standing)).toEqual({
      kept: [".a color: blue"],
      movedOut: [".a margin: 1px"],
      base: [".a padding: 5px", ".a width: 3px", ".b color: olive"],
      protonKept: [".a color: blue"],
      protonOnly161: [".a padding: 2px"],
      baseDrift: [".b color: green"],
    });
    expect(undo.map((each) => each.prop)).toEqual(["margin"]);
    expect(base.map((each) => each.prop)).toEqual(["padding", "width", "color"]);
  });

  it("undoes a pseudo-element's own declarations where Nova's for it are undone", () => {
    const panel = ".panel.selected::after";
    const reference = build({ "a.css": `${panel} { color: red; }` });
    const target = build({
      "a.css": `${panel} { content: ""; position: absolute; color: red; }
        .panel::before { content: ""; }
        .panel { outline: none; }
        @media ${NOVA} { ${panel} { outline-offset: -1px; } .panel { outline-color: red; } }
        @media (prefers-contrast) { ${panel} { inset: 0; } }`,
    });
    const { standing, undo } = alignBuilds(reference, target, new Map());
    expect(byStanding(standing)).toEqual({
      kept: [`${panel} color: red`],
      pseudoBeside: [`${panel} content: ""`, `${panel} position: absolute`],
      // Another pseudo-element, an element, and other conditions stand elsewhere.
      base: ['.panel::before content: ""', ".panel outline: none", `${panel} inset: 0`],
      novaBlock: [`${panel} outline-offset: -1px`, ".panel outline-color: red"],
      protonKept: [`${panel} color: red`],
    });
    expect(undo.map((each) => each.prop)).toEqual([
      "content",
      "position",
      "outline-offset",
      "outline-color",
    ]);
  });

  it("decides a pseudo-element's own declarations element by element after a split", () => {
    const target = build({
      "a.css": `.old::after, .new::after { content: ""; --own: 1px; }
        .old::before, .new::before { content: ""; }
        @media ${NOVA} { .old::before, .new::before { outline-offset: 2px; } }
        .gone::after, .new2::after { content: ""; }
        @media ${NOVA} { .gone::after, .new2::after { outline: none; } }`,
    });
    const tree = JSON.stringify("document");
    const protonHas = new Set([".old"].map((base) => `${tree}\n${base}`));
    const { standing, undo } = alignBuilds(build({ "a.css": "" }), target, new Map(), protonHas);
    const bases = (standingOf: Standing) =>
      [...standing]
        .filter(([, each]) => each === standingOf)
        .map(([each]) => `${each.subjects.map((subject) => subject.base).join(", ")} ${each.prop}`);
    // Content is undone on .old alone, and the new token beside it there; on
    // .new both stay. A Nova block on every subject takes the rule's content
    // with it on each, .new included.
    expect(bases("unmarked")).toEqual([".old content", ".old content"]);
    expect(bases("pseudoBeside")).toEqual([".old --own", ".new content", ".gone, .new2 content"]);
    expect(bases("base")).toEqual([".new content", ".new --own"]);
    expect(undo.map((each) => each.prop)).toEqual([
      "content",
      "--own",
      "content",
      "content",
      "outline-offset",
      "content",
      "outline",
    ]);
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

  it("pairs a declaration of a shadow tree only with one in the shadow trees of the same kinds of element", () => {
    const label = ".label { color: red; }";
    const texts = { "a.css": label, "c.css": label, "s.css": ".s { color: red; }" };
    const reference = readDeclarations(
      occurrencesOf({ texts, shadow: { "moz-a": ["a.css", "s.css"], "moz-b": ["s.css"] } }),
      () => true,
    ).declared;
    const target = readDeclarations(
      occurrencesOf({
        texts,
        shadow: { "moz-b": ["s.css"], "moz-a": ["s.css"], "moz-c": ["c.css"] },
      }),
      () => true,
    ).declared;
    const { standing } = alignBuilds(reference, target, new Map());
    expect(byStanding(standing)).toEqual({
      kept: [".s color: red"],
      base: [".label color: red"],
      protonKept: [".s color: red"],
      baseDrift: [".label color: red"],
    });
  });

  it("states no image the target no longer has, and keeps the target's own in its place", () => {
    const GONE = "chrome://browser/skin/add-circle-fill.svg";
    // The helper serves a sheet named a.css as chrome://test/skin/a.css.
    const SHEET = "a.css";
    const reference = build({
      [SHEET]: `#zoom { list-style-image: url(${GONE}); color: red; }
        #density { --menuitem-icon: url("customizableui/density.svg"); }`,
    });
    const target = build({
      [SHEET]: `#zoom { list-style-image: url(chrome://browser/skin/plus-12.svg); color: blue; }`,
    });
    const protonHas = new Set([`${JSON.stringify("document")}\n#zoom`]);
    // A relative URL is read against its sheet, as Firefox reads it.
    const gone = new Set([GONE, "chrome://test/skin/customizableui/density.svg"]);
    const found = alignBuilds(reference, target, new Map(), protonHas, gone);
    expect(found.gone.map((each) => `${each.selector} ${each.prop}`)).toEqual([
      "#zoom list-style-image",
      "#density --menuitem-icon",
    ]);
    expect(found.proton.map((each) => each.prop)).toEqual(["color"]);
    expect(byStanding(found.standing)).toEqual({
      base: ["#zoom list-style-image: url(chrome://browser/skin/plus-12.svg)"],
      unmarked: ["#zoom color: blue"],
      baseDrift: ["#zoom color: red"],
    });
    // Not knowing what is gone, the target's image is undone and Proton's stated again.
    const unknowing = alignBuilds(reference, target, new Map(), protonHas);
    expect(unknowing.gone).toEqual([]);
    expect(byStanding(unknowing.standing)).toMatchObject({
      unmarked: [
        "#zoom list-style-image: url(chrome://browser/skin/plus-12.svg)",
        "#zoom color: blue",
      ],
    });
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

  it("reads an icon the target moved as the target's in what the reference build has only with Nova", () => {
    const reference = build({
      "a.css": `.a { color: red; }
        @media ${NOVA} { .a { list-style-image: url(${MOVED}); } }`,
    });
    const target = build({ "a.css": `.a { color: red; list-style-image: url(${MOVED_TO}); }` });
    const moved = (aliases: ReadonlyMap<string, string>) =>
      byStanding(alignBuilds(reference, target, aliases).standing);
    expect(moved(new Map([[MOVED, MOVED_TO]]))).toMatchObject({
      movedOut: [`.a list-style-image: url(${MOVED_TO})`],
    });
    expect(moved(new Map())).toMatchObject({ base: [`.a list-style-image: url(${MOVED_TO})`] });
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
