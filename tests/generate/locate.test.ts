import { describe, expect, it } from "vitest";
import { AREAS, subjectKey } from "../../src/generate/areas.ts";
import {
  candidates,
  checkDeadPremise,
  checkRoots,
  type Hit,
  locateIn,
  type Place,
  placeSubjects,
  type RawLocation,
  rootCounts,
  type SceneLocation,
  type Subject,
} from "../../src/generate/locate.ts";

const hit = (
  document: readonly Place[],
  shadow: readonly Place[] = [],
  movable: Partial<Hit["movable"]> = {},
): Hit => ({ document, shadow, movable: { document: false, shadow: false, ...movable } });

const scene = (
  found: SceneLocation["found"],
  more: Partial<SceneLocation> = {},
): SceneLocation => ({
  found,
  misnamed: [],
  elements: 100,
  roots: {},
  targets: [],
  ...more,
});

const NONE = { dropDead: false, customizable: false } as const;
const tabsButton: Subject = { tree: "document", base: "#new-tab-button" };
const resultRow: Subject = { tree: "document", base: ".urlbarView-row" };
const lostRow: Subject = { tree: "document", base: ".urlbarView-gone" };
const nowhere: Subject = { tree: "document", base: "#nothing-here" };
const checkbox: Subject = { tree: { hosts: ["moz-checkbox"] }, base: "label" };
const keyOf = (subject: Subject) => subjectKey(subject.tree, subject.base);

describe("candidates", () => {
  it("tries a subject as written, then ever looser, down to its last compound", () => {
    expect(candidates("xul|toolbar:not([collapsed]) > .toolbarbutton-1:hover")).toEqual([
      "xul|toolbar:not([collapsed]) > .toolbarbutton-1:hover",
      "toolbar:not([collapsed]) > .toolbarbutton-1",
      "toolbar > .toolbarbutton-1",
      ".toolbarbutton-1",
    ]);
  });

  it("unwraps an :is() of one selector, keeps one of several, and keeps :root and :host", () => {
    expect(candidates(":is(.a) > :is(#b, #c):hover")[1]).toBe(".a > :is(#b, #c)");
    expect(candidates(":root:hover #x:host")[1]).toBe(":root #x:host");
  });

  it("gives no candidate that a combinator would start or end", () => {
    expect(candidates(":hover > .x")).toEqual([":hover > .x", "", "", ".x"]);
  });
});

describe("placeSubjects", () => {
  const raw: RawLocation = {
    subjects: [tabsButton, resultRow, lostRow, nowhere, checkbox],
    scenes: {
      idle: scene([
        [hit(["tabs"]), null, null, hit(["tabs", "window"])],
        [hit(["nova"]), null, null, null],
        [hit([]), hit([]), hit([]), hit([])],
        [null, null, null, null],
        [hit([], ["window"]), null, null, null],
      ]),
      sidebarOpen: scene([
        [hit([]), null, null, hit(["sidebar"])],
        [null, null, null, null],
        [null, null, null, null],
        [hit([]), null, null, null],
        [null, null, null, hit([], ["sidebar"])],
      ]),
    },
  };

  it("places a subject in the union of the areas of every scene and level", () => {
    const located = placeSubjects(raw, NONE);
    expect(located.placed.get(keyOf(tabsButton))).toEqual({
      document: ["tabs", "window", "sidebar"],
      shadow: [],
    });
  });

  it("keeps what was found in a shadow tree apart from what was found in the document", () => {
    expect(placeSubjects(raw, NONE).placed.get(keyOf(checkbox))).toEqual({
      document: [],
      shadow: ["window", "sidebar"],
    });
  });

  it("places a subject found only inside what is left to Nova in no area, and does not call it unplaced", () => {
    const located = placeSubjects(raw, NONE);
    expect(located.placed.get(keyOf(resultRow))).toEqual({ document: [], shadow: [] });
    expect(located.unplaced.has(keyOf(resultRow))).toBe(false);
  });

  it("calls a subject unplaced when no candidate found anything anywhere", () => {
    const located = placeSubjects(raw, NONE);
    expect([...located.unplaced].sort()).toEqual([keyOf(lostRow), keyOf(nowhere)].sort());
    expect(located.placed.has(keyOf(lostRow))).toBe(false);
  });

  it("marks unplaced subjects that name the URL bar's results dead only when asked", () => {
    expect(placeSubjects(raw, NONE).dead.size).toBe(0);
    const located = placeSubjects(raw, { dropDead: true, customizable: false });
    expect([...located.dead]).toEqual([keyOf(lostRow)]);
    // Dead subjects stay unplaced; the dead ones are a subset.
    expect(located.unplaced.has(keyOf(lostRow))).toBe(true);
    // A placed subject that names them is not dead.
    expect(located.dead.has(keyOf(resultRow))).toBe(false);
  });

  describe("customization", () => {
    const movable: RawLocation = {
      subjects: [tabsButton, checkbox, nowhere],
      scenes: {
        idle: scene(
          [
            [hit(["tabs"], [], { document: true }), null, null, null],
            [hit(["urlbar"], ["urlbar"], { shadow: true }), null, null, null],
            [null, null, null, null],
          ],
          { targets: ["window", "tabs"] },
        ),
        sidebarOpen: scene(
          [
            [hit([]), null, null, null],
            [null, null, null, null],
            [null, null, null, null],
          ],
          { targets: ["menus", "nova"] },
        ),
      },
    };

    it("leaves a subject in a customization target where it was found unless asked", () => {
      expect(placeSubjects(movable, NONE).placed.get(keyOf(tabsButton))).toEqual({
        document: ["tabs"],
        shadow: [],
      });
    });

    it("widens a subject found in a customization target to every area that holds one", () => {
      const located = placeSubjects(movable, { dropDead: false, customizable: true });
      expect(located.placed.get(keyOf(tabsButton))).toEqual({
        document: ["tabs", "window", "menus"],
        shadow: [],
      });
      // Only the tree in which it was found movable is widened.
      expect(located.placed.get(keyOf(checkbox))).toEqual({
        document: ["urlbar"],
        shadow: ["tabs", "window", "urlbar", "menus"],
      });
      expect(located.unplaced.has(keyOf(nowhere))).toBe(true);
    });
  });

  it("refuses a scene that answers for another list of subjects", () => {
    const short: RawLocation = { subjects: [tabsButton, nowhere], scenes: { idle: scene([[]]) } };
    expect(() => placeSubjects(short, NONE)).toThrow(/idle.*1.*2/);
  });
});

describe("checkDeadPremise", () => {
  it("holds when no scene shows an element named like the results outside them", () => {
    expect(checkDeadPremise({ subjects: [], scenes: { idle: scene([]) } })).toEqual([]);
  });

  it("names each scene with such an element, and the element", () => {
    const raw: RawLocation = {
      subjects: [],
      scenes: {
        idle: scene([]),
        urlbarResults: scene([], { misnamed: ["div#.urlbarView-planted"] }),
      },
    };
    const problems = checkDeadPremise(raw);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/urlbarResults.*div#\.urlbarView-planted/);
  });
});

describe("rootCounts and checkRoots", () => {
  const every = Object.fromEntries(AREAS.flatMap((area) => area.roots).map((root) => [root, 1]));

  it("counts every root of every area in every scene, absent ones as 0", () => {
    const counts = rootCounts({
      subjects: [],
      scenes: { idle: scene([], { roots: { ":root": 1, panel: 43 } }) },
    });
    expect(Object.keys(counts.idle ?? {}).sort()).toEqual(Object.keys(every).sort());
    expect(counts.idle?.panel).toBe(43);
    expect(counts.idle?.["#TabsToolbar"]).toBe(0);
  });

  it("holds when every root matches in some scene", () => {
    const counts = rootCounts({
      subjects: [],
      scenes: {
        idle: scene([], { roots: { ...every, "#sidebar-box": 0 } }),
        sidebarOpen: scene([], { roots: { "#sidebar-box": 1 } }),
      },
    });
    expect(checkRoots(counts)).toEqual([]);
  });

  it("names a root that matches nothing in any scene, as a renamed one would, with its area", () => {
    const counts = rootCounts({
      subjects: [],
      scenes: { idle: scene([], { roots: { ...every, "#TabsToolbar": 0 } }) },
    });
    const problems = checkRoots(counts);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/#TabsToolbar.*tabs/);
  });
});

describe("locateIn", () => {
  it("can be sent to Firefox as source", () => {
    expect(() => new Function(`return (${locateIn.toString()});`)).not.toThrow();
  });
});
