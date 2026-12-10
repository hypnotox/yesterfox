import { afterEach, describe, expect, it, vi } from "vitest";
import { AREAS, subjectKey } from "../../src/generate/areas.ts";
import {
  CUSTOMIZATION_TARGET,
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
const oneOffs: Subject = { tree: "document", base: ".search-one-offs" };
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

  it("gives no candidate that lost the subject's own compound, and takes the last compound from one that kept it", () => {
    expect(candidates("#a ~ :is(#b) > :is(.c, .d)")).toEqual([
      "#a ~ :is(#b) > :is(.c, .d)",
      "#a ~ #b > :is(.c, .d)",
      "",
      ":is(.c, .d)",
    ]);
    // A descendant combinator is a space, which trimming would hide.
    expect(candidates("#tabs[x] .tab :is(.icon, .label)").slice(2)).toEqual([
      "",
      ":is(.icon, .label)",
    ]);
    expect(candidates("#tabs > [selected]").slice(1)).toEqual([
      "#tabs > [selected]",
      "",
      "[selected]",
    ]);
  });

  it("finds the last compound outside parentheses", () => {
    expect(candidates(":root:active-view-transition-type(a, b)")[3]).toBe(
      ":root:active-view-transition-type(a, b)",
    );
  });
});

describe("placeSubjects", () => {
  const raw: RawLocation = {
    subjects: [tabsButton, resultRow, lostRow, nowhere, checkbox, oneOffs],
    scenes: {
      idle: scene([
        [hit(["tabs"]), null, null, hit(["tabs", "window"])],
        [hit(["nova"]), null, null, null],
        [hit([]), hit([]), hit([]), hit([])],
        [null, null, null, null],
        [hit([], ["window"]), null, null, null],
        [hit(["nova"]), null, null, hit(["nova"])],
      ]),
      sidebarOpen: scene([
        [hit([]), null, null, hit(["sidebar"])],
        [null, null, null, null],
        [null, null, null, null],
        [hit([]), null, null, null],
        [null, null, null, hit([], ["sidebar"])],
        [null, null, null, null],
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

  it("calls a subject found only inside what is left to Nova unplaced when it does not name that part", () => {
    const located = placeSubjects(raw, { dropDead: true, customizable: false });
    expect(located.unplaced.has(keyOf(oneOffs))).toBe(true);
    expect(located.placed.has(keyOf(oneOffs))).toBe(false);
    expect(located.dead.has(keyOf(oneOffs))).toBe(false);
  });

  it("calls a subject unplaced when no candidate found anything anywhere", () => {
    const located = placeSubjects(raw, NONE);
    expect([...located.unplaced].sort()).toEqual(
      [keyOf(lostRow), keyOf(nowhere), keyOf(oneOffs)].sort(),
    );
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

// A window small enough to read at a glance, for running `locateIn` outside
// Firefox. Its selectors are lists of compounds of a tag, an id, classes and
// `:root`; anything else is refused, as Firefox refuses an invalid selector.
class FakeTree {
  readonly children: FakeElement[] = [];
  parentNode: FakeTree | undefined;
  adopt(children: readonly FakeElement[]): this {
    for (const child of children) {
      child.parentNode = this;
      this.children.push(child);
    }
    return this;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const all = (tree: FakeTree): FakeElement[] =>
      tree.children.flatMap((child) => [child, ...all(child)]);
    return all(this).filter((element) => element.matches(selector));
  }
  getRootNode(): FakeTree {
    return this.parentNode ? this.parentNode.getRootNode() : this;
  }
}
class FakeDocument extends FakeTree {}
class FakeShadowRoot extends FakeTree {
  readonly host: FakeElement;
  constructor(host: FakeElement) {
    super();
    this.host = host;
  }
  isUAWidget() {
    return false;
  }
}
class FakeElement extends FakeTree {
  readonly localName: string;
  readonly id: string;
  readonly classes: string[];
  openOrClosedShadowRoot: FakeShadowRoot | undefined;
  content: FakeTree | undefined;
  constructor(compound: string) {
    super();
    const [, tag = "", rest = ""] = /^([\w-]+)(.*)$/.exec(compound) ?? [];
    this.localName = tag;
    this.id = /#([\w-]+)/.exec(rest)?.[1] ?? "";
    this.classes = [...rest.matchAll(/\.([\w-]+)/g)].map((match) => match[1] as string);
  }
  get parentElement(): FakeElement | null {
    return this.parentNode instanceof FakeElement ? this.parentNode : null;
  }
  getAttribute(name: string): string | null {
    return name === "class" && this.classes.length > 0 ? this.classes.join(" ") : null;
  }
  matches(selector: string): boolean {
    return selector.split(",").some((compound) => {
      const parts = /^\s*([\w-]+|\*)?((?:[#.][\w-]+|:root)*)\s*$/.exec(compound);
      if (!parts || !(parts[1] || parts[2])) throw new SyntaxError(`Not a selector: ${selector}`);
      const [, tag, rest = ""] = parts;
      return (
        (!tag || tag === "*" || tag === this.localName) &&
        [...rest.matchAll(/([#.]|:root)([\w-]*)/g)].every(([, kind, name]) =>
          kind === "#"
            ? this.id === name
            : kind === "."
              ? this.classes.includes(name as string)
              : this.parentNode instanceof FakeDocument,
        )
      );
    });
  }
}
const h = (
  compound: string,
  children: FakeElement[] = [],
  more: { shadow?: FakeElement[]; content?: FakeElement[] } = {},
): FakeElement => {
  const element = new FakeElement(compound).adopt(children);
  if (more.shadow) element.openOrClosedShadowRoot = new FakeShadowRoot(element).adopt(more.shadow);
  if (more.content) element.content = new FakeTree().adopt(more.content);
  return element;
};

describe("locateIn", () => {
  it("can be sent to Firefox as source", () => {
    expect(() => new Function(`return (${locateIn.toString()});`)).not.toThrow();
  });

  describe("in a window", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const run = (lists: string[][]): SceneLocation => {
      const window = new FakeDocument().adopt([
        h("html", [
          h("toolbar#TabsToolbar", [
            h("hbox.customization-target", [
              h("toolbarbutton#new-tab-button"),
              h("toolbaritem#with-menu", [h("panel", [h("button#in-movable-panel")])]),
            ]),
            h("panel#tab-menu", [h("button#deep")]),
            h("moz-host", [], {
              shadow: [h("span.inner"), h("template", [], { content: [h("span.templated")] })],
            }),
          ]),
          h("hbox#urlbar-container", [
            h("div.urlbarView", [h("div.urlbarView-row"), h("panel", [h("button#nova-panel")])]),
          ]),
          h("div.urlbarView-planted"),
          h("template#BrowserToolbarPalette", [], { content: [h("toolbarbutton#library-button")] }),
        ]),
      ]);
      vi.stubGlobal("document", window);
      vi.stubGlobal("ShadowRoot", FakeShadowRoot);
      return locateIn(
        lists,
        [
          { id: "window", roots: [":root"] },
          { id: "tabs", roots: ["#TabsToolbar"] },
          { id: "urlbar", roots: ["#urlbar-container"] },
          { id: "menus", roots: ["panel"] },
        ],
        ".urlbarView",
        CUSTOMIZATION_TARGET,
        ["urlbarView"],
      );
    };
    const one = (form: string) => run([[form]]).found[0]?.[0];

    it("places an element by its innermost root, and in the window without one", () => {
      expect(one("#deep")?.document).toEqual(["menus"]);
      expect(one("#TabsToolbar")?.document).toEqual(["tabs"]);
      expect(one("#urlbar-container, #deep, .urlbarView-planted")?.document).toEqual([
        "menus",
        "urlbar",
        "window",
      ]);
    });

    it("places everything inside a part left to Nova there, roots inside it included", () => {
      expect(one(".urlbarView-row")?.document).toEqual(["nova"]);
      expect(one("#nova-panel")?.document).toEqual(["nova"]);
    });

    it("keeps elements of shadow trees and their templates apart, placed by their host", () => {
      expect(one(".inner")).toEqual({
        document: [],
        shadow: ["tabs"],
        movable: { document: false, shadow: false },
      });
      expect(one(".templated")?.shadow).toEqual(["tabs"]);
    });

    it("calls movable what sits in a customization target or the palette with no root between", () => {
      expect(one("#new-tab-button")?.movable.document).toBe(true);
      expect(one("#library-button")).toEqual({
        document: ["window"],
        shadow: [],
        movable: { document: true, shadow: false },
      });
      expect(one("#in-movable-panel")).toEqual({
        document: ["menus"],
        shadow: [],
        movable: { document: false, shadow: false },
      });
      // A target is not movable by itself being one.
      expect(one(".customization-target")?.movable.document).toBe(false);
    });

    it("answers null for no form and for one the browser refuses", () => {
      expect(run([["", "> .x", "#deep"]]).found[0]?.map((found) => found !== null)).toEqual([
        false,
        false,
        true,
      ]);
    });

    it("reports the misnamed elements, the roots, the targets and the elements", () => {
      const location = run([]);
      expect(location.misnamed).toEqual(["div#.urlbarView-planted"]);
      expect(location.roots).toEqual({
        ":root": 1,
        "#TabsToolbar": 1,
        "#urlbar-container": 1,
        panel: 3,
      });
      expect(location.targets).toEqual(["tabs", "window"]);
      // 17 in the document, 2 in the shadow tree, and 1 in each template.
      expect(location.elements).toBe(21);
    });
  });
});
