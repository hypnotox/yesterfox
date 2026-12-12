import { describe, expect, it } from "vitest";
import { REFERENCE_BUILD, TARGETS } from "../../src/firefox/pins.ts";
import { SCENES } from "../../src/firefox/scenes.ts";
import {
  ACCEPTED,
  type Accepted,
  type Added,
  accepting,
  applies,
  type Gone,
  matches,
  type NotRestored,
  refusals,
  restoring,
  staleEntries,
  usage,
} from "../../src/verify/accepted.ts";

const claim = {
  systems: ["win32", "darwin"],
  versions: ["162.0"],
  scenes: ["splitViewNotification"],
  what: "The bar's icon sits higher.",
  reason: "A rule inside the bar's own tree.",
  evidence: "infobar.css:100",
} as const;
const notRestored = (overrides: Partial<NotRestored> = {}): NotRestored => ({
  ...claim,
  kind: "notRestored",
  key: "#bar/div:1",
  names: ["margin-top", "align-self"],
  ...overrides,
});
const gone = (overrides: Partial<Gone> = {}): Gone => ({
  ...claim,
  kind: "gone",
  keys: ["#bar/div:1"],
  ...overrides,
});
const added = (overrides: Partial<Added> = {}): Added => ({
  ...claim,
  kind: "added",
  keys: ["#bar/moz-button:1"],
  ...overrides,
});
const where = {
  platform: "win32",
  version: "162.0",
  scene: "splitViewNotification",
} as const;
const ran = {
  platform: "win32",
  version: "162.0",
  scenes: Object.keys(SCENES),
  kinds: ["notRestored", "gone", "added"],
} as const;
const difference = (key: string, name: string, a = "0px", b = "5px") => ({
  key,
  name,
  a,
  b,
});

describe("applies", () => {
  it("holds only on the entry's systems, versions, and scenes", () => {
    expect(applies(notRestored(), where)).toBe(true);
    expect(applies(notRestored(), { ...where, platform: "linux" })).toBe(false);
    expect(applies(notRestored(), { ...where, version: "161.0" })).toBe(false);
    expect(applies(notRestored(), { ...where, scene: "idle" })).toBe(false);
  });

  it("holds in every scene for an entry that names none", () => {
    const { scenes: _, ...everywhere } = notRestored();
    expect(applies(everywhere, { ...where, scene: "idle" })).toBe(true);
  });
});

describe("matches", () => {
  it("takes a listed property of the listed key, and nothing else", () => {
    expect(matches(notRestored(), difference("#bar/div:1", "margin-top"))).toBe(true);
    expect(matches(notRestored(), difference("#bar/div:1", "padding-top"))).toBe(false);
    expect(matches(notRestored(), difference("#bar/div:2", "margin-top"))).toBe(false);
    expect(matches(notRestored(), difference("#bar/div:1/img:1", "margin-top"))).toBe(false);
  });

  it("takes a pinned property only with Proton's and the restore's values as pinned", () => {
    const pinned = notRestored({
      names: ["box.y"],
      values: { proton: "10px", restored: "13px" },
    });
    expect(matches(pinned, difference("#bar/div:1", "box.y", "10px", "13px"))).toBe(true);
    expect(matches(pinned, difference("#bar/div:1", "box.y", "10px", "14px"))).toBe(false);
    expect(matches(pinned, difference("#bar/div:1", "box.y", "13px", "10px"))).toBe(false);
  });

  it("takes every element inside a root of a gone or added entry, through children, shadow trees and pseudo-elements", () => {
    for (const entry of [gone(), added()]) {
      const [root = ""] = entry.keys;
      for (const key of [root, `${root}/span:1`, `${root}>>/div:1/img:2`, `${root}::before`]) {
        expect(matches(entry, { key }), key).toBe(true);
      }
    }
  });

  it("leaves out a sibling whose key only starts like a root", () => {
    const byId = gone({ keys: ["#bar"] });
    expect(matches(byId, { key: "#barista" })).toBe(false);
    expect(matches(byId, { key: "#barista/div:1" })).toBe(false);
    expect(matches(gone(), { key: "#bar/div:10" })).toBe(false);
    expect(matches(gone(), { key: "#bar" })).toBe(false);
  });

  it("takes what is inside any of an entry's roots", () => {
    const two = gone({ keys: ["#a", "#b/div:1"] });
    expect(matches(two, { key: "#a/span:1" })).toBe(true);
    expect(matches(two, { key: "#b/div:1" })).toBe(true);
    expect(matches(two, { key: "#b/div:2" })).toBe(false);
  });
});

describe("accepting", () => {
  it("accepts only entries of the kind asked for that apply where the difference was found", () => {
    const entries = [gone(), notRestored({ versions: ["163.0"] }), notRestored()];
    const accept = accepting(entries, where, "notRestored");
    expect(accept(difference("#bar/div:1", "margin-top"))).toBe("2:margin-top");
    expect(accept(difference("#bar/div:1", "padding-top"))).toBeUndefined();
    expect(
      accepting(
        entries,
        { ...where, scene: "idle" },
        "notRestored",
      )(difference("#bar/div:1", "margin-top")),
    ).toBeUndefined();
  });

  it("names the root of a gone or added entry when the root itself is found, and what is inside it otherwise", () => {
    const entries = [notRestored(), gone({ keys: ["#a", "#b"] }), added({ keys: ["#c"] })];
    expect(accepting(entries, where, "gone")({ key: "#b" })).toBe("1:#b");
    expect(accepting(entries, where, "gone")({ key: "#b/div:1" })).toBe("1:inside #b");
    expect(accepting(entries, where, "gone")({ key: "#c" })).toBeUndefined();
    expect(accepting(entries, where, "added")({ key: "#c>>/span:1" })).toBe("2:inside #c");
  });
});

describe("restoring", () => {
  it("accepts what the restore changes inside an added root only on the properties the entry says it restores", () => {
    const entries = [gone({ keys: ["#c"] }), added({ keys: ["#c"], restores: ["border-radius"] })];
    const restored = restoring(entries, where);
    expect(restored(difference("#c/span:1", "border-radius", "4px", "8px"))).toBe(
      "1:restores border-radius",
    );
    expect(restored(difference("#c/span:1", "padding-top"))).toBeUndefined();
    expect(restored(difference("#d", "border-radius"))).toBeUndefined();
    expect(
      restoring(entries, { ...where, platform: "linux" })(difference("#c", "border-radius")),
    ).toBeUndefined();
  });

  it("accepts nothing the restore changes on an added entry that names no property it restores", () => {
    expect(restoring([added()], where)(difference("#bar/moz-button:1", "color"))).toBeUndefined();
  });
});

describe("staleEntries", () => {
  it("names each property of an applying entry that matched nothing in the whole run", () => {
    const entries = [notRestored()];
    expect(staleEntries(entries, new Set(), ran)).toEqual([
      { entry: entries[0], slot: "margin-top", label: "#bar/div:1 margin-top" },
      { entry: entries[0], slot: "align-self", label: "#bar/div:1 align-self" },
    ]);
    expect(staleEntries(entries, new Set(["0:margin-top"]), ran)).toEqual([
      { entry: entries[0], slot: "align-self", label: "#bar/div:1 align-self" },
    ]);
    expect(staleEntries(entries, new Set(["0:margin-top", "0:align-self"]), ran)).toEqual([]);
  });

  it("names each root of a gone or added entry that was not itself found", () => {
    for (const entry of [gone({ keys: ["#a", "#b"] }), added({ keys: ["#a", "#b"] })]) {
      const take = accepting([entry], where, entry.kind);
      const used = new Set([
        take({ key: "#a" }),
        take({ key: "#a/div:1" }),
        take({ key: "#b>>/span:1" }),
      ]);
      expect(staleEntries([entry], new Set([...used].map(String)), ran)).toEqual([
        { entry, slot: "#b", label: "#b and everything inside it" },
      ]);
    }
  });

  it("names each property an added entry restores that the restore never changed", () => {
    const entries = [added({ restores: ["color", "border-radius"] })];
    const taken = restoring(entries, where)(difference("#bar/moz-button:1", "color"));
    const used = new Set([taken ?? "", "0:#bar/moz-button:1"]);
    expect(staleEntries(entries, used, ran)).toEqual([
      {
        entry: entries[0],
        slot: "restores border-radius",
        label: "border-radius restored inside #bar/moz-button:1",
      },
    ]);
  });

  it("leaves alone an entry that the run could not have matched", () => {
    const entries = [
      notRestored({ systems: ["linux"] }),
      notRestored({ versions: ["163.0"] }),
      notRestored({ scenes: ["notAScene"] }),
    ];
    expect(staleEntries(entries, new Set(), ran)).toEqual([]);
  });

  it("leaves alone an entry of a kind the run did not ask about", () => {
    const entries = [gone(), added()];
    expect(staleEntries(entries, new Set(), { ...ran, kinds: ["notRestored"] })).toEqual([]);
  });
});

describe("usage", () => {
  it("tells for every entry whether the run could match it, and which properties or roots it did", () => {
    const entries = [notRestored(), notRestored({ systems: ["linux"] }), gone()];
    expect(usage(entries, new Set(["0:margin-top", "2:#bar/div:1"]), ran)).toEqual([
      {
        entry: entries[0],
        inRange: true,
        used: ["margin-top"],
        stale: ["align-self"],
      },
      { entry: entries[1], inRange: false, used: [], stale: [] },
      { entry: entries[2], inRange: true, used: ["#bar/div:1"], stale: [] },
    ]);
  });
});

describe("refusals", () => {
  it("refuses an entry that names the reference build", () => {
    expect(refusals([notRestored({ versions: ["161.0"] })])).toEqual([
      "#bar/div:1: names the reference build 161.0; accepted differences are for a target.",
    ]);
    expect(refusals([notRestored({ versions: ["161.0", "162.0"] })])).toEqual([
      "#bar/div:1: names the reference build 161.0; accepted differences are for a target.",
    ]);
    expect(refusals([notRestored({ versions: [] })])).toHaveLength(1);
  });

  it("refuses geometry without values pinned for one system", () => {
    const box = notRestored({ names: ["box.y"], systems: ["darwin"] });
    expect(refusals([box])).toEqual([
      "#bar/div:1: box.y is geometry, so its entry pins Proton's and the restore's values for one system.",
    ]);
    const pinned = { ...box, values: { proton: "10px", restored: "13px" } };
    expect(refusals([pinned])).toEqual([]);
    expect(refusals([{ ...pinned, systems: ["win32", "darwin"] }])).toHaveLength(1);
  });

  it("refuses pinned values on more than one property, since one pin holds for each", () => {
    const values = { proton: "10px", restored: "13px" };
    expect(refusals([notRestored({ values })])).toEqual([
      "#bar/div:1: pins values for 2 properties; an entry with pinned values names one.",
    ]);
    expect(refusals([notRestored({ names: ["margin-top"], values })])).toEqual([]);
  });

  it("refuses geometry among what an added entry restores", () => {
    expect(refusals([added({ restores: ["color", "box.y"] })])).toEqual([
      "#bar/moz-button:1: restores box.y, but geometry is accepted only with values pinned for one system.",
    ]);
    expect(refusals([added({ restores: ["color"] })])).toEqual([]);
  });

  it("refuses an entry that is empty, repeats itself, or holds a root inside another", () => {
    expect(refusals([notRestored({ names: [] })])).toHaveLength(1);
    expect(refusals([notRestored({ names: ["color", "color"] })])).toHaveLength(1);
    expect(refusals([gone({ keys: [] })])).toHaveLength(1);
    expect(refusals([gone({ keys: ["#a", "#a/div:1"] })])).toEqual([
      "#a, #a/div:1: #a/div:1 is inside another of its roots.",
    ]);
    expect(refusals([added({ restores: [] })])).toHaveLength(1);
    expect(refusals([notRestored({ systems: [] })])).toHaveLength(1);
    expect(refusals([notRestored({ what: "" })])).toHaveLength(1);
  });
});

describe("ACCEPTED", () => {
  const pinned = new Set(
    [REFERENCE_BUILD, ...TARGETS.map(({ pins }) => pins)].flatMap((pins) =>
      Object.values(pins).map((pin) => pin.version),
    ),
  );

  it("holds nothing the entries are refused for", () => {
    expect(refusals(ACCEPTED)).toEqual([]);
  });

  it("names only pinned versions and scenes that exist", () => {
    for (const each of ACCEPTED satisfies readonly Accepted[]) {
      for (const version of each.versions) expect(pinned).toContain(version);
      for (const scene of each.scenes ?? []) expect(Object.keys(SCENES)).toContain(scene);
    }
  });
});
