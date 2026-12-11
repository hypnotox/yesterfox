import { describe, expect, it } from "vitest";
import {
  assessTiming,
  type LaunchTiming,
  LIMITS,
  median,
  rotation,
  runRounds,
  sizeLimits,
  timedAllButOne,
} from "../../src/verify/timing.ts";

const at = (densityMs: number, customMs = densityMs, launchMs = densityMs): LaunchTiming => ({
  launchMs,
  densityMs,
  customMs,
});

describe("median", () => {
  it("takes the middle value, or the mean of the two middle values", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });
});

describe("rotation", () => {
  it("starts each round one later, so every variant takes every place", () => {
    const names = ["whole", "a", "b"];
    const orders = [0, 1, 2, 3].map((round) => rotation(names, round));
    expect(orders).toEqual([
      ["whole", "a", "b"],
      ["a", "b", "whole"],
      ["b", "whole", "a"],
      ["whole", "a", "b"],
    ]);
    for (const name of names) {
      expect(new Set(orders.slice(0, 3).map((order) => order.indexOf(name)))).toEqual(
        new Set([0, 1, 2]),
      );
    }
  });
});

describe("runRounds", () => {
  it("times every variant once per round, one at a time, in rotated order", async () => {
    const variants = [{ name: "whole" }, { name: "a" }, { name: "b" }];
    const order: string[] = [];
    let running = 0;
    let most = 0;
    const timed = await runRounds(variants, 2, async ({ name }) => {
      running++;
      most = Math.max(most, running);
      order.push(name);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return at(order.length);
    });
    expect(most).toBe(1);
    expect(order).toEqual(["whole", "a", "b", "a", "b", "whole"]);
    expect(timed).toEqual([
      { whole: at(1), a: at(2), b: at(3) },
      { a: at(4), b: at(5), whole: at(6) },
    ]);
  });

  it("fails as the timing of one variant fails", async () => {
    const failing = runRounds([{ name: "whole" }, { name: "a" }], 1, async ({ name }) => {
      if (name === "a") throw new Error("The marker of a is not loaded.");
      return at(1);
    });
    await expect(failing).rejects.toThrow("The marker of a is not loaded.");
  });

  it("refuses two variants of one name before timing either", async () => {
    let timedAny = false;
    const twice = runRounds([{ name: "whole" }, { name: "whole" }], 1, async () => {
      timedAny = true;
      return at(1);
    });
    await expect(twice).rejects.toThrow("whole");
    expect(timedAny).toBe(false);
  });
});

describe("assessTiming", () => {
  it("takes each round's ratio against the whole restore in that round, and their median", () => {
    // The machine is twice as slow in round 2: paired, a stays 1.5 times the whole restore.
    const timed = [
      { whole: at(10, 2, 1000), a: at(15, 2, 1200) },
      { whole: at(20, 4, 2000), a: at(30, 2, 2400) },
      { whole: at(10, 2, 1000), a: at(16, 3, 1100) },
    ];
    const { ratios, worst, wholeMs, problems } = assessTiming(timed, "whole");
    expect(problems).toEqual([]);
    expect(ratios.a?.L2).toEqual({ ratio: 1.5, rounds: [1.5, 1.5, 1.6] });
    expect(ratios.a?.L3).toEqual({ ratio: 1, rounds: [1, 0.5, 1.5] });
    expect(ratios.a?.L4.ratio).toBeCloseTo(1.2);
    expect(ratios.whole).toBeUndefined();
    expect(wholeMs).toEqual({ L2: 10, L3: 2, L4: 1000 });
    expect(worst.L2).toEqual({
      variant: "a",
      ratio: 1.5,
      limit: LIMITS.L2,
      rounds: [1.5, 1.5, 1.6],
    });
  });

  it("gives the worst variant under each limit", () => {
    const timed = [{ whole: at(10, 10, 10), a: at(19, 11, 12), b: at(12, 15, 11) }];
    const { worst } = assessTiming(timed, "whole");
    expect(worst.L2?.variant).toBe("a");
    expect(worst.L3?.variant).toBe("b");
    expect(worst.L4?.variant).toBe("a");
  });

  it("passes a ratio at the limit and fails one above it", () => {
    const atLimit = [{ whole: at(10, 10, 10), a: at(25, 20, 15) }];
    expect(assessTiming(atLimit, "whole").problems).toEqual([]);
    const above = [{ whole: at(10, 10, 10), a: at(25.1, 20, 15) }];
    const { problems } = assessTiming(above, "whole");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^L2: a .*2\.51 times as long as whole, above the limit of 2\.5\./);
  });

  it("names every variant over a limit, not only the worst", () => {
    const timed = [{ whole: at(10, 10, 10), a: at(26, 10, 10), b: at(30, 10, 10) }];
    const { worst, problems } = assessTiming(timed, "whole");
    expect(worst.L2?.variant).toBe("b");
    expect(problems).toHaveLength(2);
    expect(problems.some((problem) => /^L2: a .*2\.60 times/.test(problem))).toBe(true);
    expect(problems.some((problem) => /^L2: b .*3\.00 times/.test(problem))).toBe(true);
  });

  it("refuses a time that is not a positive number, and still judges the other variants", () => {
    const timed = [{ whole: at(10, 1, 10), a: at(10, 3, 10), b: at(10, Number.NaN, 10) }];
    const { worst, problems } = assessTiming(timed, "whole");
    expect(worst.L3?.variant).toBe("a");
    expect(problems).toHaveLength(2);
    expect(problems.some((problem) => problem.includes("b") && problem.includes("L3"))).toBe(true);
    expect(problems.some((problem) => /^L3: a .*3\.00 times/.test(problem))).toBe(true);

    const zero = assessTiming([{ whole: at(10, 0, 10), a: at(10, 0, 10) }], "whole");
    expect(zero.problems).toHaveLength(2);
    expect(zero.problems.every((problem) => problem.includes("L3"))).toBe(true);
    expect(zero.worst.L3).toBeUndefined();
  });

  it("fails every variant against a lower limit", () => {
    const timed = [{ whole: at(10, 10, 10), a: at(11, 11, 11) }];
    const strict = { ...LIMITS, L2: 1, L3: 1, L4: 1 };
    const { problems } = assessTiming(timed, "whole", strict);
    expect(problems.map((problem) => problem.slice(0, 3))).toEqual(["L2:", "L3:", "L4:"]);
  });

  it("names a missing round, and pairs only the rounds that have both", () => {
    const timed = [
      { whole: at(10), a: at(15, 15, 10) },
      { a: at(100) },
      { whole: at(10), a: at(17, 17, 10) },
      { whole: at(10) },
    ];
    const { ratios, problems } = assessTiming(timed, "whole");
    expect(problems).toEqual(["Round 2 has no time for whole.", "Round 4 has no time for a."]);
    expect(ratios.a?.L2).toEqual({ ratio: 1.6, rounds: [1.5, 1.7] });
  });

  it("refuses a variant never timed with the whole restore, and a whole restore timed alone", () => {
    const apart = assessTiming([{ whole: at(10) }, { a: at(10) }], "whole");
    expect(apart.problems).toContain("a was never timed in the same round as whole.");
    expect(apart.worst).toEqual({});
    expect(assessTiming([{ whole: at(10) }], "whole").problems).toEqual([
      "Nothing was timed against whole.",
    ]);
    expect(assessTiming([{ a: at(10) }], "whole").problems).toContain(
      "Round 1 has no time for whole.",
    );
  });
});

describe("sizeLimits", () => {
  const parts = { head: 2_600, colours: 790_000, window: 1_087_000, tabs: 400_000 };
  const allButOne = { "colours+tabs+window": 3_840_000, "colours+window+urlbar": 3_000_000 };

  it("gives the largest part file and join", () => {
    expect(sizeLimits(parts, allButOne)).toEqual({
      largestPart: { name: "window", bytes: 1_087_000, limit: LIMITS.partBytes },
      worstAllButOne: {
        name: "colours+tabs+window",
        bytes: 3_840_000,
        limit: LIMITS.allButOneBytes,
      },
      problems: [],
    });
  });

  it("passes a file at its limit and fails one above it", () => {
    expect(sizeLimits({ window: LIMITS.partBytes }, { a: LIMITS.allButOneBytes }).problems).toEqual(
      [],
    );
    const { problems } = sizeLimits(
      { window: LIMITS.partBytes + 1, tabs: 1 },
      { a: LIMITS.allButOneBytes + 1 },
    );
    expect(problems).toEqual([
      `L5: the part file window has ${LIMITS.partBytes + 1} bytes, above the limit of ${LIMITS.partBytes}.`,
      `L5: the join that leaves one area out a has ${LIMITS.allButOneBytes + 1} bytes, above the limit of ${LIMITS.allButOneBytes}.`,
    ]);
  });

  it("refuses to measure nothing", () => {
    expect(sizeLimits({}, allButOne).problems).toEqual(["L5: there is no part file to measure."]);
  });
});

describe("timedAllButOne", () => {
  it("picks the two largest joins, the first by name of equal ones", () => {
    const sizes = { c: 3, a: 5, b: 5, d: 1 };
    expect(timedAllButOne(sizes)).toEqual(["a", "b"]);
    expect(timedAllButOne({ only: 1 })).toEqual(["only"]);
  });
});
