import postcss from "postcss";
import { describe, expect, it } from "vitest";
import {
  AREAS,
  type AreaId,
  areaRules,
  areaScope,
  type Located,
  subjectKey,
} from "../../src/generate/areas.ts";
import {
  deriveParts,
  deriveRestore,
  propertySubjects,
  type RestoreProbe,
  unmarkedSubjects,
} from "../../src/generate/derive.ts";
import type { SheetProbe, Tree } from "../../src/generate/sheets.ts";
import { AREA_IDS, CHROME_PARTS } from "../../src/restore/choices.ts";
import {
  assembleHead,
  assembleStylesheets,
  checkPartFiles,
  partBody,
} from "../../src/restore/restore.ts";
import { probeOf, type SheetSpec } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';
const MOVED = "chrome://global/skin/media/audio.svg";
const MOVED_TO = "resource://content-accessible/media/audio.svg";

const LONGHANDS = {
  color: ["color"],
  width: ["width"],
  "list-style-image": ["list-style-image"],
  padding: ["padding-top", "padding-right", "padding-bottom", "padding-left"],
};

/** A probe of both builds, with what was found of the icons. */
function probeFor(
  reference: SheetSpec,
  target: SheetSpec,
  facts: { reference?: Partial<SheetProbe>; target?: Partial<SheetProbe> } = {},
  protonHas: readonly string[] = [],
): RestoreProbe {
  return {
    protonHas,
    ...probeOf(reference, { longhands: LONGHANDS, elementKinds: ["hbox"], ...facts.reference }),
    version: "161.0",
    icons: [],
    iconFiles: [],
    target: {
      sheets: probeOf(target, { longhands: LONGHANDS, elementKinds: ["hbox"], ...facts.target }),
      icons: {
        version: "162.0",
        located: [{ url: MOVED, by: "text", urls: [MOVED_TO] }],
        notLocated: [],
        asksNova: [],
        added: [],
        gone: [],
      },
    },
  };
}

const REFERENCE: SheetSpec = {
  document: ["a.css"],
  texts: {
    "a.css": `.mute { list-style-image: url(${MOVED}); color: red; }
      #bar { padding: 1px; }
      @media not ${NOVA} { .tab { width: 2px; } .play { list-style-image: url(${MOVED}); } }`,
  },
};
const TARGET: SheetSpec = {
  document: ["a.css"],
  texts: {
    "a.css": `.mute { list-style-image: url(${MOVED_TO}); color: red; }
      #bar { padding: 1px; }
      @media ${NOVA} { .tab { width: 4px; } }`,
  },
};

describe("deriveRestore", () => {
  it("undoes what the target applies of Nova's and states Proton's again, with the target's URLs", () => {
    const { sheets, report } = deriveRestore(probeFor(REFERENCE, TARGET));
    const css = sheets.chrome.map((part) => part.css).join("\n");
    expect(css).toContain(".tab& {\n  width: revert !important;");
    expect(css).toContain(".tab& {\n  width: 2px !important;");
    expect(css).not.toContain("browser.nova.enabled");
    expect(css).toContain(`.play& {\n  list-style-image: url(${MOVED_TO}) !important;`);
    expect(css).not.toContain(MOVED);
    expect(report.alignment).toMatchObject({
      versions: { reference: "161.0", target: "162.0" },
      counts: { properties: { kept: 3, protonKept: 3, novaBlock: 1, protonOnly161: 2 } },
      undone: { novaBlock: [{ selector: ".tab", declaration: "width: 4px" }] },
      protonLost: {
        protonOnly161: [
          { selector: ".tab", declaration: "width: 2px" },
          { selector: ".play", declaration: `list-style-image: url(${MOVED_TO})` },
        ],
      },
      urlAliases: { [MOVED]: MOVED_TO },
      longhandsDiffering: [],
    });
  });

  it("asks about the subjects of the target's own declarations, and undoes those Proton's window has", () => {
    const target: SheetSpec = {
      document: ["a.css"],
      texts: {
        "a.css": `${TARGET.texts["a.css"]} #bar { width: 3px; } .fresh { width: 1px; } #bar::part(x) { width: 2px; }`,
      },
    };
    const tree = JSON.stringify("document");
    expect(unmarkedSubjects(probeFor(REFERENCE, target))).toEqual([
      { tree: "document", base: "#bar" },
      { tree: "document", base: ".fresh" },
    ]);
    const { sheets, report } = deriveRestore(probeFor(REFERENCE, target, {}, [`${tree}\n#bar`]));
    const css = sheets.chrome.map((part) => part.css).join("\n");
    expect(css).toContain("#bar& {\n  width: revert !important;");
    expect(css).not.toContain(".fresh& {\n  width: revert !important;");
    expect(report.alignment).toMatchObject({
      undone: { unmarked: [{ selector: "#bar", declaration: "width: 3px" }] },
      base: [
        { selector: ".fresh", declaration: "width: 1px" },
        { selector: "#bar::part(x)", declaration: "width: 2px" },
      ],
      // No user stylesheet can name a part, so the baseline cannot reach it.
      unreachable: [{ selector: "#bar::part(x)", declaration: "width: 2px" }],
    });
  });

  it("reproduces the same restore from a probe that was written out and read back", () => {
    const probe = probeFor(REFERENCE, TARGET);
    const again = JSON.parse(JSON.stringify(probe)) as RestoreProbe;
    expect(deriveRestore(again)).toEqual(deriveRestore(probe));
  });

  it("refuses two probes of different windows", () => {
    expect(() =>
      deriveRestore(
        probeFor(REFERENCE, TARGET, {
          target: { documentUrl: "chrome://browser/content/other.xhtml" },
        }),
      ),
    ).toThrow(/probed in different windows/);
  });

  it("refuses a property it states whose longhands differ between the builds", () => {
    const changed = { padding: ["padding-top", "padding-bottom"] };
    const longhands = { ...LONGHANDS, ...changed };
    const unused = deriveRestore(probeFor(REFERENCE, TARGET, { target: { longhands } }));
    expect(unused.report.alignment.longhandsDiffering).toEqual(["padding"]);
    const used: SheetSpec = {
      document: ["a.css"],
      texts: { "a.css": `${TARGET.texts["a.css"]} @media ${NOVA} { #bar { padding: 0; } }` },
    };
    expect(() => deriveRestore(probeFor(REFERENCE, used, { target: { longhands } }))).toThrow(
      /longhands of padding differ/,
    );
  });

  it("reaches the kinds of element of the target's window, and lists those of one build only", () => {
    const { report } = deriveRestore(
      probeFor(REFERENCE, TARGET, {
        reference: { elementKinds: ["hbox", "split-view-footer"] },
        target: { elementKinds: ["hbox", "address-footer"] },
      }),
    );
    expect(report.alignment.kinds).toEqual({
      onlyInReference: ["split-view-footer"],
      onlyInTarget: ["address-footer"],
    });
  });
});

describe("the restore in parts", () => {
  // Nova's rules for subjects of each kind the locate pass may report.
  const SPEC: SheetSpec = {
    document: ["a.css"],
    shadow: { "moz-button": ["b.css"], "moz-toggle": ["c.css"] },
    texts: {
      "a.css": `:root { --gap: 1px; } #tab-x, .win-y, .gone, .dead-row { padding: 1px; }
        @media ${NOVA} { :root { --gap: 2px; } #tab-x, .win-y, .gone, .dead-row { padding: 0; } }`,
      "b.css": `:host { width: 1px; } @media ${NOVA} { :host { width: 2px; } }`,
      "c.css": `:host { width: 1px; } @media ${NOVA} { :host { width: 2px; } }`,
    },
  };
  const kinds = { elementKinds: ["hbox", "moz-button", "moz-toggle"] };
  const probe = probeFor(SPEC, SPEC, { reference: kinds, target: kinds });
  const button: Tree = { hosts: ["moz-button"] };
  const toggle: Tree = { hosts: ["moz-toggle"] };
  const at = (document: AreaId[], shadow: AreaId[] = []) => ({ document, shadow });
  /** `#tab-x` in tabs, `.win-y` in the window, the button's host in the window and inside a shadow tree in tabs; the rest found nowhere, `.dead-row` only in what is left to Nova. */
  const LOCATED: Located = {
    placed: new Map([
      [subjectKey("document", "#tab-x"), at(["tabs"])],
      [subjectKey("document", ".win-y"), at(["window"])],
      [subjectKey(button, ":is(moz-button)"), at(["window"], ["tabs"])],
    ]),
    unplaced: new Set([
      subjectKey("document", ".gone"),
      subjectKey("document", ".dead-row"),
      subjectKey(toggle, ":is(moz-toggle)"),
    ]),
    dead: new Set([subjectKey("document", ".dead-row")]),
  };
  const parts = deriveParts(probe, LOCATED);
  const whole = deriveRestore(probe);

  /** The subjects of an area's body, apart for its rules under its container query and the others. */
  const subjectsOf = (id: AreaId) => {
    const found = { gated: new Set<string>(), held: new Set<string>() };
    postcss.parse(parts.bodies[id].text).walkRules((rule) => {
      if (!rule.selector.includes("&")) return;
      const gated =
        rule.parent?.parent?.type === "atrule" && rule.parent.parent.name === "container";
      found[gated ? "gated" : "held"].add(rule.selector.slice(0, rule.selector.indexOf("&")));
    });
    return { gated: [...found.gated].sort(), held: [...found.held].sort() };
  };

  it("lists every subject the property part asks about, once", () => {
    expect(
      propertySubjects(probe)
        .map(({ tree, base }) => subjectKey(tree, base))
        .sort(),
    ).toEqual([...LOCATED.placed.keys(), ...LOCATED.unplaced].sort());
  });

  it("keeps in each area what was found there and what was found nowhere, but not what can only be in a part left to Nova", () => {
    expect(subjectsOf("tabs").held).toEqual([
      "#tab-x",
      ".gone",
      ":is(moz-button)",
      ":is(moz-toggle)",
    ]);
    expect(subjectsOf("window").held).toEqual([
      ".gone",
      ".win-y",
      ":is(moz-button)",
      ":is(moz-toggle)",
    ]);
    for (const id of ["urlbar", "sidebar", "menus"] as const) {
      expect(subjectsOf(id).held).toEqual([".gone", ":is(moz-toggle)"]);
    }
    expect(Object.values(parts.bodies).some((body) => body.text.includes(".dead-row"))).toBe(false);
    // Blocks are gated, one for the undoing and one for the replay, whatever subjects they hold.
    expect(parts.stats).toEqual({
      tabs: { subjects: 4, gated: 2 },
      window: { subjects: 4, gated: 2 },
      urlbar: { subjects: 2, gated: 2 },
      sidebar: { subjects: 2, gated: 2 },
      menus: { subjects: 2, gated: 2 },
    });
  });

  it("gates a shadow tree's rules on the area only for a subject found inside a shadow tree there, or found nowhere", () => {
    expect(subjectsOf("tabs").gated).toEqual([":is(moz-button)", ":is(moz-toggle)"]);
    for (const id of ["window", "urlbar", "sidebar", "menus"] as const) {
      expect(subjectsOf(id).gated).toEqual([":is(moz-toggle)"]);
    }
  });

  it("holds every rule of an area's body to that area", () => {
    for (const id of AREA_IDS) {
      const { inArea, gate } = areaScope(id);
      const parents: postcss.Rule[] = [];
      postcss.parse(parts.bodies[id].text).walkRules((rule) => {
        if (rule.parent?.type === "atrule" && rule.selector !== ":root") parents.push(rule);
      });
      expect(parents.length).toBeGreaterThan(0);
      for (const rule of parents) {
        const query = rule.parent as postcss.AtRule;
        if (query.name === "container") {
          expect(query.params).toBe(gate);
          expect(rule.selector.endsWith(":where(:not(:root, :root *))")).toBe(true);
        } else {
          expect(rule.selector).toContain(`:where(${inArea})`);
        }
      }
    }
  });

  it("makes the colours the whole restore's token part and the head the whole restore's layers and namespaces", () => {
    const [tokens] = whole.sheets.chrome;
    expect(tokens?.css).toContain("--gap: 1px");
    expect(parts.bodies.colours).toEqual(partBody("colours", tokens?.css ?? ""));
    expect(parts.head).toEqual(assembleHead(whole.sheets.chrome, areaRules()));
    const layersOf = (text: string) => /^@layer ([^{;]+);$/m.exec(text)?.[1]?.split(", ") ?? [];
    const monolith = assembleStylesheets({ chrome: whole.sheets.chrome, content: [] }).userChrome;
    expect(layersOf(parts.head.text)).toEqual(["yesterfox-area", ...layersOf(monolith)]);
    const files = {
      head: parts.head.text,
      bodies: Object.fromEntries(CHROME_PARTS.map((id) => [id, parts.bodies[id].text])) as Record<
        (typeof CHROME_PARTS)[number],
        string
      >,
    };
    expect(checkPartFiles(files, tokens?.css ?? "")).toEqual([]);
    expect(AREAS.map(({ id }) => id)).toEqual(Object.keys(parts.stats));
  });

  it("refuses subjects that were not located, which belong to another probe", () => {
    const unplaced = new Set(LOCATED.unplaced);
    unplaced.delete(subjectKey("document", ".gone"));
    expect(() => deriveParts(probe, { ...LOCATED, unplaced })).toThrow(/\.gone/);
  });
});
