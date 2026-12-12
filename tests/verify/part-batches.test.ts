import { describe, expect, it } from "vitest";
import type { Capture } from "../../src/capture/model.ts";
import { AREA_IDS, type AreaId } from "../../src/restore/choices.ts";
import type { JoinedSelection } from "../../src/restore/restore.ts";
import type { JoinedAnswers } from "../../src/verify/containment.ts";
import {
  ALL_AREAS,
  batchesOf,
  everyMix,
  keyOf,
  type PartsEvidence,
  partsJudge,
  partsSample,
  rekeyAnswers,
  type Sampled,
} from "../../src/verify/part-batches.ts";
import { makeCapture } from "../helpers/capture.ts";
import { ELEMENTS, partsState, partsWindow } from "../helpers/parts.ts";

describe("keyOf", () => {
  it("names the base and the areas ticked in the order the site shows them", () => {
    expect(keyOf([])).toBe("colours");
    expect(keyOf(["sidebar", "tabs"])).toBe("colours+tabs+sidebar");
    expect(ALL_AREAS).toBe("colours+tabs+window+urlbar+sidebar+menus");
  });
});

describe("everyMix", () => {
  it("gives every set of areas once, none and all included", () => {
    const keys = everyMix().map(keyOf);
    expect(keys).toHaveLength(32);
    expect(new Set(keys).size).toBe(32);
    expect(keys[0]).toBe("colours");
    expect(keys.at(-1)).toBe(ALL_AREAS);
  });
});

describe("partsSample", () => {
  const sample = partsSample();
  const where = (each: Sampled) => `${each.on} ${each.scene}/${each.state}`;

  it("captures the 48 browsers of the plan, 12 batches of four", () => {
    expect(sample).toHaveLength(48);
    expect(batchesOf(sample, 4).map((batch) => batch.length)).toEqual(Array(12).fill(4));
  });

  it("captures every mix of areas in the idle window's default state", () => {
    const idle = sample.filter((each) => where(each) === "target idle/default");
    expect(idle.map((each) => keyOf(each.ticked)).sort()).toEqual(everyMix().map(keyOf).sort());
  });

  it("captures the base alone, every part joined, and the areas each other scene opens", () => {
    const keys = (state: string) =>
      sample.filter((each) => where(each) === state).map((each) => keyOf(each.ticked));
    expect(keys("target urlbarResults/default")).toEqual([
      "colours",
      ALL_AREAS,
      "colours+urlbar",
      "colours+window",
    ]);
    expect(keys("target splitViewNotification/default")).toEqual([
      "colours",
      ALL_AREAS,
      "colours+tabs",
      "colours+window",
    ]);
    expect(keys("target sidebarOpen/default")).toEqual([
      "colours",
      ALL_AREAS,
      "colours+sidebar",
      "colours+window",
    ]);
    for (const state of ["compact", "dark", "alpenglow"]) {
      expect(keys(`target idle/${state}`)).toEqual(["colours"]);
    }
    expect(keys("reference idle/default")).toEqual(["colours"]);
  });

  it("captures each state's base alone first and every part joined next, before its other combinations", () => {
    const seen = new Map<string, number>();
    for (const each of sample) {
      const at = seen.get(where(each)) ?? 0;
      if (at === 0) expect(each.ticked).toEqual([]);
      if (at === 1) expect(each.ticked).toEqual(AREA_IDS);
      seen.set(where(each), at + 1);
    }
  });

  it("keeps a picture of the base alone in each scene and of each area alone in the idle window", () => {
    const pictured = sample
      .filter((each) => each.picture)
      .map((each) => `${each.scene} ${keyOf(each.ticked)}`);
    expect(pictured.sort()).toEqual(
      [
        "idle colours",
        "urlbarResults colours",
        "splitViewNotification colours",
        "sidebarOpen colours",
        ...AREA_IDS.map((id) => `idle colours+${id}`),
      ].sort(),
    );
  });
});

// The lines of each part in a joined sheet, and rules on the first line of
// each element's own area, as the browser with every part joined lists them.
const RANGES = {
  head: [1, 9],
  colours: [10, 19],
  tabs: [20, 29],
  window: [30, 39],
  urlbar: [40, 49],
  sidebar: [50, 59],
  menus: [60, 69],
} as const;
const allJoined: JoinedSelection = { text: "", ranges: RANGES, markers: {} };

function answers(capture: Capture, leak: Record<string, number[]> = {}): JoinedAnswers {
  const lines: Record<string, number[]> = {};
  for (const element of capture.elements) {
    const area = ELEMENTS[element.key]?.area;
    if (area) lines[element.key] = [RANGES.colours[0], RANGES[area][0]];
  }
  return {
    rules: {
      keys: capture.elements.map((element) => element.key),
      lines: { ...lines, ...leak },
      unread: [],
    },
    loaded: {},
  };
}

function evidence(): PartsEvidence {
  const { target, whole } = partsState();
  return {
    whole: new Map([["idle/default", { target, whole }]]),
    allJoined,
    longhands: {},
    reference: { version: "161.0", proton: partsWindow("target"), unseen: [] },
  };
}

const at = (ticked: readonly AreaId[], on: Sampled["on"] = "target"): Sampled => ({
  ticked,
  scene: "idle",
  state: "default",
  on,
  picture: false,
});
const joinedCapture = (leak: Record<string, number[]> = {}) => {
  const capture = partsWindow({ ticked: AREA_IDS });
  return { ...capture, after: answers(capture, leak) };
};

// Room for every combination a test adds in the idle window.
const SAMPLE = partsSample();

describe("partsJudge", () => {
  it("lets go of a state's captures once its last one in the sample is judged", () => {
    const once = partsJudge(evidence(), [at([])]);
    expect(once.add(at([]), partsWindow({ ticked: [] }))).toEqual([]);
    expect(() => once.add(at([]), partsWindow({ ticked: [] }))).toThrow(/judged already/);
  });

  it("keeps what R6 needs of a state with every part joined after its last capture", () => {
    const judge = partsJudge(evidence(), [at([]), at(AREA_IDS)]);
    judge.add(at([]), partsWindow({ ticked: [] }));
    judge.add(at(AREA_IDS), joinedCapture());
    expect(() => judge.add(at(["tabs"]), partsWindow({ ticked: ["tabs"] }))).toThrow(
      /judged already/,
    );
    const { problems, owned } = judge.finish();
    expect(problems).toEqual([]);
    expect(owned.sidebar.cells).toBeGreaterThan(0);
  });

  it("passes the combinations of a state that hold their areas as the whole restore does", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    expect(judge.add(at([]), partsWindow({ ticked: [] }))).toEqual([]);
    expect(judge.add(at(AREA_IDS), joinedCapture())).toEqual([]);
    expect(judge.add(at(["tabs", "urlbar"]), partsWindow({ ticked: ["tabs", "urlbar"] }))).toEqual(
      [],
    );
    const result = judge.finish();
    expect(result.problems).toEqual([]);
    expect(result.checked).toEqual({
      colours: ["idle/default"],
      "colours+tabs+urlbar": ["idle/default"],
    });
    expect(result.allJoined).toEqual(["idle/default"]);
    expect(result.coloursShare.all).toBeGreaterThan(0);
    expect(result.states["idle/default"]?.allJoined?.areas).toMatchObject({ tabs: 2, none: 1 });
  });

  it("names the combination, scene, and state of each problem", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    judge.add(at([]), partsWindow({ ticked: [] }));
    judge.add(at(AREA_IDS), joinedCapture());
    const unticked = partsWindow({ ticked: ["tabs"] }, { "#nav-bar": { "padding-top": "4px" } });
    expect(judge.add(at(["tabs"]), unticked)).toEqual([
      expect.stringMatching(/^parts colours\+tabs, idle, default: R3: .*#nav-bar padding-top/),
    ]);
  });

  it("withdraws the excuse for layout in ticked areas where a part's rules leak into another area (R7)", () => {
    const narrower = { "#tab": { width: "90px" } };
    const passing = partsJudge(evidence(), SAMPLE);
    passing.add(at([]), partsWindow({ ticked: [] }));
    passing.add(at(AREA_IDS), joinedCapture());
    expect(passing.add(at(["tabs"]), partsWindow({ ticked: ["tabs"] }, narrower))).toEqual([]);

    const leaking = partsJudge(evidence(), SAMPLE);
    leaking.add(at([]), partsWindow({ ticked: [] }));
    const joined = leaking.add(at(AREA_IDS), joinedCapture({ "#nav-bar": [RANGES.tabs[0]] }));
    expect(joined).toEqual([expect.stringMatching(/^parts .*, idle, default: R7: /)]);
    expect(leaking.add(at(["tabs"]), partsWindow({ ticked: ["tabs"] }, narrower))).toEqual([
      expect.stringMatching(
        /R2: layout values .* not excused, since the rules of a part are not held/,
      ),
    ]);
  });

  it("withdraws the excuse where every part joined is not the whole restore (R5)", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    judge.add(at([]), partsWindow({ ticked: [] }));
    const short = partsWindow({ ticked: AREA_IDS }, { "#sidebar-box": { "padding-top": "3px" } });
    const found = judge.add(at(AREA_IDS), { ...short, after: answers(short) });
    expect(found.some((problem) => /: R5: /.test(problem))).toBe(true);
    const narrower = partsWindow({ ticked: ["tabs"] }, { "#tab": { width: "90px" } });
    expect(judge.add(at(["tabs"]), narrower)).toEqual([
      expect.stringMatching(/not excused, since all parts joined are not the whole restore/),
    ]);
  });

  it("refuses a combination that comes before the base alone or every part joined", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    expect(() => judge.add(at(["tabs"]), partsWindow({ ticked: ["tabs"] }))).toThrow(
      /came before the base alone or every part joined/,
    );
    judge.add(at([]), partsWindow({ ticked: [] }));
    expect(() => judge.add(at(["tabs"]), partsWindow({ ticked: ["tabs"] }))).toThrow(/came before/);
  });

  it("checks in the idle window that Firefox loaded every part joined as written", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    judge.add(at([]), partsWindow({ ticked: [] }));
    const capture = joinedCapture();
    const found = judge.add(at(AREA_IDS), {
      ...capture,
      after: { ...capture.after, loaded: null },
    });
    expect(found).toEqual([
      `parts ${ALL_AREAS}, idle, default: loaded: Firefox has not loaded the restore's stylesheet.`,
    ]);
    expect(judge.finish().states["idle/default"]?.allJoined?.loaded).toHaveLength(1);
  });

  it("refuses every part joined captured without its rules", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    judge.add(at([]), partsWindow({ ticked: [] }));
    expect(() => judge.add(at(AREA_IDS), partsWindow({ ticked: AREA_IDS }))).toThrow(
      /without asking for its rules/,
    );
  });

  it("fails an area that changes nothing over the base alone (R6)", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    judge.add(at([]), partsWindow({ ticked: [] }));
    judge.add(at(AREA_IDS), joinedCapture());
    const proof = evidence();
    const { target } = partsState();
    // The whole restore and the base alone agree on the sidebar.
    const whole = partsWindow("whole", { "#sidebar-box": { "padding-top": "3px" } });
    const same = partsJudge(
      { ...proof, whole: new Map([["idle/default", { target, whole }]]) },
      SAMPLE,
    );
    same.add(at([]), partsWindow({ ticked: [] }));
    const joined = partsWindow({ ticked: AREA_IDS }, { "#sidebar-box": { "padding-top": "3px" } });
    same.add(at(AREA_IDS), { ...joined, after: answers(joined) });
    expect(same.finish().problems).toContainEqual(
      expect.stringMatching(/^parts: R6: the sidebar part changes nothing/),
    );
    expect(judge.finish().problems).toEqual([]);
  });

  it("holds the base alone on the reference build to Proton unchanged, its own properties aside", () => {
    const judge = partsJudge(evidence(), SAMPLE);
    // The head names each element's area, which Proton without it does not.
    const same = partsWindow("target", { "#nav-bar": { "--yesterfox-area": "window" } });
    expect(judge.add(at([], "reference"), same)).toEqual([]);
    const changed = partsWindow("target", { "#nav-bar": { "border-radius": "4px" } });
    expect(partsJudge(evidence(), SAMPLE).add(at([], "reference"), changed)).toEqual([
      expect.stringMatching(
        /^parts colours, idle, default on 161\.0: The restore changes Proton itself/,
      ),
    ]);
  });
});

describe("rekeyAnswers", () => {
  it("keys the answers about matched rules as the capture is compared", () => {
    const raw = makeCapture({ "#a": {}, "#a/box:1": { parent: "#a" } });
    const asCompared = {
      ...raw,
      elements: raw.elements.map((element) =>
        element.key === "#a/box:1" ? { ...element, key: "#a/image:1" } : element,
      ),
    };
    const answers: JoinedAnswers = {
      rules: { keys: ["#a", "#a/box:1"], lines: { "#a/box:1": [3] }, unread: ["#a/box:1"] },
      loaded: null,
    };
    expect(rekeyAnswers(answers, raw, asCompared).rules).toEqual({
      keys: ["#a", "#a/image:1"],
      lines: { "#a/image:1": [3] },
      unread: ["#a/image:1"],
    });
    expect(rekeyAnswers(answers, raw, raw)).toBe(answers);
  });
});
