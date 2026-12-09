import { describe, expect, it } from "vitest";
import { REFERENCE_BUILD, TARGET_BUILD } from "../../src/firefox/pins.ts";
import { SCENES } from "../../src/firefox/scenes.ts";
import {
  ACCEPTED,
  type Accepted,
  accepting,
  applies,
  matches,
  staleEntries,
  usage,
} from "../../src/verify/accepted.ts";

const entry = (overrides: Partial<Accepted> = {}): Accepted => ({
  kind: "notRestored",
  key: "#bar/div:1",
  names: ["margin-top", "align-self"],
  systems: ["win32", "darwin"],
  versions: ["161.0"],
  scenes: ["splitViewNotification"],
  what: "The bar's icon sits higher.",
  reason: "A rule inside the bar's own tree.",
  evidence: "infobar.css:100",
  ...overrides,
});
const where = { platform: "win32", version: "161.0", scene: "splitViewNotification" } as const;
const ran = {
  platform: "win32",
  version: "161.0",
  scenes: Object.keys(SCENES),
  kinds: ["notRestored", "gone", "novaNew"],
} as const;
const difference = (key: string, name: string) => ({ key, name, a: "0px", b: "5px" });

describe("applies", () => {
  it("holds only on the entry's systems, versions, and scenes", () => {
    expect(applies(entry(), where)).toBe(true);
    expect(applies(entry(), { ...where, platform: "linux" })).toBe(false);
    expect(applies(entry(), { ...where, version: "162.0" })).toBe(false);
    expect(applies(entry(), { ...where, scene: "idle" })).toBe(false);
  });

  it("holds in every scene for an entry that names none", () => {
    const { scenes: _, ...everywhere } = entry();
    expect(applies(everywhere, { ...where, scene: "idle" })).toBe(true);
  });
});

describe("matches", () => {
  it("takes a listed property of the listed key, and nothing else", () => {
    expect(matches(entry(), difference("#bar/div:1", "margin-top"))).toBe(true);
    expect(matches(entry(), difference("#bar/div:1", "padding-top"))).toBe(false);
    expect(matches(entry(), difference("#bar/div:2", "margin-top"))).toBe(false);
  });

  it("takes every property of a key that is gone", () => {
    const gone = entry({ kind: "gone", names: [] });
    expect(matches(gone, difference("#bar/div:1", "padding-top"))).toBe(true);
    expect(matches(gone, difference("#bar/div:2", "padding-top"))).toBe(false);
  });
});

describe("accepting", () => {
  it("accepts only entries of the kind asked for that apply where the difference was found", () => {
    const entries = [entry({ kind: "novaNew" }), entry({ versions: ["162.0"] }), entry()];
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
});

describe("staleEntries", () => {
  it("names each property of an applying entry that matched nothing in the whole run", () => {
    const entries = [entry()];
    expect(staleEntries(entries, new Set(), ran)).toEqual([
      { entry: entries[0], name: "margin-top" },
      { entry: entries[0], name: "align-self" },
    ]);
    expect(staleEntries(entries, new Set(["0:margin-top"]), ran)).toEqual([
      { entry: entries[0], name: "align-self" },
    ]);
    expect(staleEntries(entries, new Set(["0:margin-top", "0:align-self"]), ran)).toEqual([]);
  });

  it("leaves alone an entry that the run could not have matched", () => {
    const entries = [
      entry({ systems: ["linux"] }),
      entry({ versions: ["162.0"] }),
      entry({ scenes: ["notAScene"] }),
    ];
    expect(staleEntries(entries, new Set(), ran)).toEqual([]);
  });

  it("leaves alone an entry of a kind the run did not ask about", () => {
    const entries = [entry({ kind: "gone", names: [] }), entry({ kind: "novaNew" })];
    expect(staleEntries(entries, new Set(), { ...ran, kinds: ["notRestored"] })).toEqual([]);
  });

  it("counts a gone entry as used once any property of its key was taken", () => {
    const entries = [entry({ kind: "gone", names: [] })];
    expect(staleEntries(entries, new Set(), ran)).toEqual([{ entry: entries[0], name: "" }]);
    const taken = accepting(entries, where, "gone")(difference("#bar/div:1", "width"));
    expect(staleEntries(entries, new Set([taken ?? ""]), ran)).toEqual([]);
  });
});

describe("usage", () => {
  it("tells for every entry whether the run could match it, and which properties it did", () => {
    const entries = [entry(), entry({ systems: ["linux"] })];
    expect(usage(entries, new Set(["0:margin-top"]), ran)).toEqual([
      { entry: entries[0], inRange: true, used: ["margin-top"], stale: ["align-self"] },
      { entry: entries[1], inRange: false, used: [], stale: [] },
    ]);
  });
});

describe("ACCEPTED", () => {
  const pinned = new Set(
    [REFERENCE_BUILD, TARGET_BUILD].flatMap((pins) =>
      Object.values(pins).map((pin) => pin.version),
    ),
  );

  it("names properties exactly where the kind asks for them, and a reason, evidence, and sentence for users", () => {
    for (const each of ACCEPTED) {
      expect(each.names.length > 0, each.key).toBe(each.kind !== "gone");
      expect(new Set(each.names).size).toBe(each.names.length);
      expect(each.systems.length).toBeGreaterThan(0);
      expect(each.what && each.reason && each.evidence, each.key).toBeTruthy();
    }
  });

  it("names only pinned versions and scenes that exist", () => {
    for (const each of ACCEPTED) {
      expect(each.versions.length).toBeGreaterThan(0);
      for (const version of each.versions) expect(pinned).toContain(version);
      for (const scene of each.scenes ?? []) expect(Object.keys(SCENES)).toContain(scene);
    }
  });
});
