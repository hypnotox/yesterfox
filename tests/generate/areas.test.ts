import { describe, expect, it } from "vitest";
import {
  AREA_PROPERTY,
  AREAS,
  areaRules,
  areaScope,
  subjectKey,
} from "../../src/generate/areas.ts";
import { BUILT_DIFFERENTLY } from "../../src/generate/structure.ts";
import { AREA_IDS } from "../../src/restore/choices.ts";

const rootsOf = (id: string) => AREAS.find((area) => area.id === id)?.roots ?? [];

describe("AREAS", () => {
  it("holds every area of SELECTABLE, in its order", () => {
    expect(AREAS.map((area) => area.id)).toEqual(AREA_IDS);
  });

  it("starts the window at the root element and no other area there", () => {
    expect(rootsOf("window")).toEqual([":root"]);
    for (const area of AREAS.filter((each) => each.id !== "window")) {
      expect(area.roots).not.toContain(":root");
    }
  });

  it("leaves no root to two areas and makes nothing left to Nova a root", () => {
    const roots = AREAS.flatMap((area) => area.roots);
    expect(new Set(roots).size).toBe(roots.length);
    for (const apart of BUILT_DIFFERENTLY) expect(roots).not.toContain(apart);
    expect(rootsOf("sidebar")).not.toContain(".sidebar-splitter");
  });
});

describe("areaScope", () => {
  const A = ":is(.urlbarView)";

  it("holds an area to its roots and stops at every other area's root and at what is left to Nova", () => {
    const R = ":is(#TabsToolbar, #vertical-tabs)";
    const F =
      ":is(#urlbar-container, #search-container, #sidebar-box, #sidebar-container, #sidebar-splitter, #sidebar-launcher-splitter, menupopup, panel, panelview, popupnotification, tooltip, #mainPopupSet)";
    expect(areaScope("tabs")).toEqual({
      id: "tabs",
      inArea: `:is(${R}, ${R} *):not(${R} ${F}, ${R} ${F} *, ${A}, ${A} *)`,
      gate: `style(${AREA_PROPERTY}: tabs)`,
    });
  });

  it("gives the window everything outside the other areas", () => {
    const { inArea } = areaScope("window");
    expect(inArea).toMatch(
      /^:is\(:root, :root \*\):not\(:is\((.*)\), :is\(\1\) \*, :is\(\.urlbarView\), :is\(\.urlbarView\) \*\)$/,
    );
    for (const area of AREAS.filter((each) => each.id !== "window")) {
      for (const root of area.roots) expect(inArea).toContain(root);
    }
  });

  it("excludes from each area the roots of every other area nested in it, never its own", () => {
    for (const area of AREAS.filter((each) => each.id !== "window")) {
      const { inArea } = areaScope(area.id);
      const excluded = /:not\(:is\([^)]*\) :is\(([^)]*)\),/.exec(inArea)?.[1]?.split(", ") ?? [];
      const others = AREAS.filter((each) => each.id !== area.id && each.id !== "window");
      expect(excluded).toEqual(others.flatMap((each) => each.roots));
      expect(excluded).not.toContain(":root");
    }
  });

  // A root inside what is left to Nova is no root (`areaRules`), so the area
  // whose roots it shares must not reach it either: `.search-one-offs-context-menu`
  // is a menupopup inside `.urlbarView` (observed on 162.0, Linux).
  it("excludes what is left to Nova from every area, also where it holds a root of the area", () => {
    for (const area of AREAS) {
      expect(areaScope(area.id).inArea.endsWith(`, ${A}, ${A} *)`)).toBe(true);
    }
  });
});

describe("areaRules", () => {
  it("names each area on its roots, never on a root inside what is left to Nova", () => {
    const css = areaRules();
    expect(css).toContain(`:is(:root) {\n  ${AREA_PROPERTY}: window !important;\n}\n`);
    expect(css).toContain(
      `:is(#TabsToolbar, #vertical-tabs):not(:is(.urlbarView) *) {\n  ${AREA_PROPERTY}: tabs !important;\n}\n`,
    );
    for (const area of AREAS) expect(css).toContain(`${AREA_PROPERTY}: ${area.id} !important;`);
  });
});

describe("subjectKey", () => {
  it("tells subjects apart by tree and base selector", () => {
    expect(subjectKey("document", ".tab")).toBe('"document"\n.tab');
    expect(subjectKey({ hosts: ["moz-button"] }, ".tab")).not.toBe(subjectKey("document", ".tab"));
  });
});
