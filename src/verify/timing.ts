// What the restore in parts costs Firefox against the whole restore
// (docs/decisions/selectable-parts.md): how much slower the window restyles
// (L2, L3) and starts (L4) with a joined userChrome.css, and how large the
// part files and joins are (L5). Restyle and start-up depend on the machine,
// so each variant is timed against the whole restore in the same round, one
// browser at a time, and the verdict is the median of those ratios.

import { checkState } from "../capture/capture.ts";
import { snapshotWhenStable } from "../capture/snapshot.ts";
import type { Platform } from "../firefox/pins.ts";
import { type BrowserConfig, withBrowser } from "../firefox/session.ts";
import { MARKER_NAMES, type Restore } from "../restore/restore.ts";

/** The timed limits: how many times the whole restore's time a variant may take. */
export type TimedLimit = "L2" | "L3" | "L4";

/**
 * The limits. L2: restyle and layout after the root's `uidensity` changes.
 * L3: the same after a custom property on the root changes. L4: from asking
 * for a browser to its first snapshot. L5: the bytes of any one part file,
 * and of the largest join that leaves one area out (MB of 10^6 bytes).
 */
export const LIMITS = {
  // 2.5 by the owner's choice of 2026-12-11, after the parts as built
  // measured 1.49 to 1.87 against the 2.0 planned (selectable-parts.md).
  L2: 2.5,
  L3: 2.0,
  L4: 1.5,
  partBytes: 3_500_000,
  allButOneBytes: 12_000_000,
} as const;

export type Limits = { readonly [K in TimedLimit]: number } & {
  readonly partBytes: number;
  readonly allButOneBytes: number;
};

/** A userChrome.css to time, by the name it is reported under. */
export interface TimedVariant {
  readonly name: string;
  readonly restore: Restore;
}

/** One browser's times, in milliseconds. */
export interface LaunchTiming {
  /** From asking for the browser to its first snapshot of the window (L4). */
  readonly launchMs: number;
  /** The median restyle after toggling `uidensity` on the root (L2). */
  readonly densityMs: number;
  /** The median restyle after changing a custom property on the root (L3). */
  readonly customMs: number;
}

/** Each round's times by variant name; a variant missing from a round was not timed in it. */
export type TimedRounds = readonly Readonly<Record<string, LaunchTiming>>[];

const MEASURED: Readonly<Record<TimedLimit, keyof LaunchTiming>> = {
  L2: "densityMs",
  L3: "customMs",
  L4: "launchMs",
};

const WHAT: Readonly<Record<TimedLimit, string>> = {
  L2: "restyles after a change of density",
  L3: "restyles after a change of a custom property on the root",
  L4: "takes to start",
};

// How often each restyle is timed in one browser; its median is the browser's time.
const RESTYLES = 20;
// The first snapshot is taken at once: no waiting for the window to settle.
const FIRST_SNAPSHOT_BUDGET_MS = 60_000;

/**
 * Times the restyle of the whole window `iterations` times after toggling
 * `uidensity` on the root, then after changing a custom property on the
 * root, each time with the style and layout flushed. Runs inside Firefox:
 * only its source is sent, so it must not use anything else from this module.
 */
export function restyle(iterations: number): { density: number[]; custom: number[] } {
  const root = document.documentElement;
  const flush = () => {
    getComputedStyle(root).getPropertyValue("color");
    return root.getBoundingClientRect().height + (document.body?.offsetHeight ?? 0);
  };
  flush();
  const density: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    if (i % 2 === 0) root.setAttribute("uidensity", "compact");
    else root.removeAttribute("uidensity");
    flush();
    density.push(performance.now() - t0);
  }
  root.removeAttribute("uidensity");
  flush();
  const custom: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    root.style.setProperty("--yesterfox-timing", String(i));
    flush();
    custom.push(performance.now() - t0);
  }
  root.style.removeProperty("--yesterfox-timing");
  return { density, custom };
}

/**
 * Starts the target with `restore` in the idle default window and times it.
 * Throws, before timing anything, unless the browser reports exactly the
 * markers `restore` sets (`checkState`), so a time never belongs to another
 * sheet than the one named.
 */
export async function timeLaunch(
  binary: string,
  platform: Platform,
  restore: Restore,
): Promise<LaunchTiming> {
  const config: BrowserConfig = { nova: true, density: "normal", scheme: "light", restore };
  const asked = Date.now();
  return withBrowser(binary, platform, config, async (client) => {
    const first = await client.executeScript(snapshotWhenStable, [
      0,
      1,
      FIRST_SNAPSHOT_BUDGET_MS,
      [...MARKER_NAMES],
      [],
      "",
    ]);
    const launchMs = Date.now() - asked;
    checkState(config, first.state);
    const times = await client.executeScript(restyle, [RESTYLES]);
    return { launchMs, densityMs: median(times.density), customMs: median(times.custom) };
  });
}

/** The order of `names` in round `round`: each round starts one later, so every variant takes every place. */
export function rotation<T>(names: readonly T[], round: number): T[] {
  return names.map((_, i) => names[(i + round) % names.length] as T);
}

/**
 * Times every variant once per round, one after another and never two at
 * once, in the order `rotation` gives. `time` times one variant.
 */
export async function runRounds<V extends { readonly name: string }>(
  variants: readonly V[],
  rounds: number,
  time: (variant: V) => Promise<LaunchTiming>,
): Promise<TimedRounds> {
  // Rounds are keyed by name, so a second variant of one name would file its times under the first.
  const seen = new Set<string>();
  for (const { name } of variants) {
    if (seen.has(name)) throw new Error(`Two variants are named ${name}; each needs its own name.`);
    seen.add(name);
  }
  const timed: Record<string, LaunchTiming>[] = [];
  for (let round = 0; round < rounds; round++) {
    const times: Record<string, LaunchTiming> = {};
    for (const variant of rotation(variants, round)) times[variant.name] = await time(variant);
    timed.push(times);
  }
  return timed;
}

/**
 * Times each variant in the target, one browser at a time, for `rounds`
 * rounds in rotated order (`runRounds`, `timeLaunch`). Include the whole
 * restore, which `assessTiming` measures the others against.
 */
export function timeVariants(
  binary: string,
  platform: Platform,
  variants: readonly TimedVariant[],
  rounds: number,
): Promise<TimedRounds> {
  return runRounds(variants, rounds, (variant) => timeLaunch(binary, platform, variant.restore));
}

/** The worst variant under one timed limit. */
export interface TimedVerdict {
  readonly variant: string;
  /** The median of `rounds`. */
  readonly ratio: number;
  readonly limit: number;
  /** The variant's ratio against the whole restore in each round both were timed in. */
  readonly rounds: readonly number[];
}

/** How the variants' times compare with the whole restore's. */
export interface TimingAssessment {
  /** Each variant's ratios but the whole restore's, by limit: the median and each round's. */
  readonly ratios: Readonly<
    Record<string, Readonly<Record<TimedLimit, { ratio: number; rounds: readonly number[] }>>>
  >;
  /** The whole restore's median times in milliseconds, by limit. */
  readonly wholeMs: Readonly<Record<TimedLimit, number>>;
  /** The worst variant per limit; absent if no variant could be compared. */
  readonly worst: Partial<Readonly<Record<TimedLimit, TimedVerdict>>>;
  readonly problems: readonly string[];
}

/**
 * Compares every variant with `whole`, the name of the whole restore's
 * variant. A variant's ratio in a round is its time over the whole
 * restore's in that round, and its verdict is the median of those ratios,
 * so that a machine slower in one round than another weighs on both alike.
 * Every variant over a limit is a problem, and so is a time that is not a
 * positive number, which no ratio can be taken from, and a round in which a
 * variant or the whole restore was not timed: its ratio is then the median
 * of the rounds that have both.
 */
export function assessTiming(
  timed: TimedRounds,
  whole: string,
  limits: Limits = LIMITS,
): TimingAssessment {
  const problems: string[] = [];
  const names = [...new Set(timed.flatMap((round) => Object.keys(round)))];
  if (!names.includes(whole)) names.unshift(whole);
  timed.forEach((round, index) => {
    const missing = names.filter((name) => !round[name]);
    if (missing.length > 0)
      problems.push(`Round ${index + 1} has no time for ${missing.join(", ")}.`);
  });

  const limitNames = Object.keys(MEASURED) as TimedLimit[];
  timed.forEach((round, index) => {
    for (const [name, timing] of Object.entries(round)) {
      for (const limit of limitNames) {
        const ms = timing[MEASURED[limit]];
        if (Number.isFinite(ms) && ms > 0) continue;
        problems.push(
          `Round ${index + 1} gives ${name} a time of ${ms} ms under ${limit}, not a positive number.`,
        );
      }
    }
  });
  const wholeMs = Object.fromEntries(
    limitNames.map((limit) => [
      limit,
      median(timed.flatMap((round) => round[whole]?.[MEASURED[limit]] ?? [])),
    ]),
  ) as Record<TimedLimit, number>;

  const variants = names.filter((name) => name !== whole);
  if (variants.length === 0) problems.push(`Nothing was timed against ${whole}.`);
  const ratios: Record<string, Record<TimedLimit, { ratio: number; rounds: number[] }>> = {};
  for (const name of variants) {
    const paired = timed.flatMap((round) => {
      const variant = round[name];
      const base = round[whole];
      return variant && base ? [{ variant, base }] : [];
    });
    if (paired.length === 0) {
      problems.push(`${name} was never timed in the same round as ${whole}.`);
      continue;
    }
    ratios[name] = Object.fromEntries(
      limitNames.map((limit) => {
        const field = MEASURED[limit];
        const rounds = paired.map(({ variant, base }) => variant[field] / base[field]);
        return [limit, { ratio: median(rounds), rounds }];
      }),
    ) as Record<TimedLimit, { ratio: number; rounds: number[] }>;
  }

  const worst: Partial<Record<TimedLimit, TimedVerdict>> = {};
  for (const limit of limitNames) {
    for (const [variant, byLimit] of Object.entries(ratios)) {
      const { ratio, rounds } = byLimit[limit];
      // A ratio that is no number comes from a time already named a problem; it is not the worst.
      if (Number.isNaN(ratio)) continue;
      if (ratio > limits[limit]) {
        problems.push(
          `${limit}: ${variant} ${WHAT[limit]} ${ratio.toFixed(2)} times as long as ${whole}, above the limit of ${limits[limit]}.`,
        );
      }
      if (worst[limit] && worst[limit].ratio >= ratio) continue;
      worst[limit] = { variant, ratio, limit: limits[limit], rounds };
    }
  }
  return { ratios, wholeMs, worst, problems };
}

/** The largest file and the largest join under L5, in bytes. */
export interface SizeAssessment {
  readonly largestPart: { readonly name: string; readonly bytes: number; readonly limit: number };
  readonly worstAllButOne: {
    readonly name: string;
    readonly bytes: number;
    readonly limit: number;
  };
  readonly problems: readonly string[];
}

/**
 * Checks L5: `parts` gives the bytes of each part file by name, and
 * `allButOne` the bytes of each joined userChrome.css that leaves one area
 * out, by its key. A file or join over its limit is a problem.
 */
export function sizeLimits(
  parts: Readonly<Record<string, number>>,
  allButOne: Readonly<Record<string, number>>,
  limits: Limits = LIMITS,
): SizeAssessment {
  const problems: string[] = [];
  const largest = (sizes: Readonly<Record<string, number>>, what: string, limit: number) => {
    const [name, bytes] = largestEntries(sizes, 1)[0] ?? ["", 0];
    if (name === "") problems.push(`L5: there is no ${what} to measure.`);
    for (const [over, size] of Object.entries(sizes)) {
      if (size > limit) {
        problems.push(`L5: the ${what} ${over} has ${size} bytes, above the limit of ${limit}.`);
      }
    }
    return { name, bytes, limit };
  };
  return {
    largestPart: largest(parts, "part file", limits.partBytes),
    worstAllButOne: largest(allButOne, "join that leaves one area out", limits.allButOneBytes),
    problems,
  };
}

/**
 * The keys of the `count` largest joins that leave one area out, the
 * variants timed besides the whole restore: restyle followed size when the
 * parts were tried. Two such joins hold every part between them.
 */
export function timedAllButOne(allButOne: Readonly<Record<string, number>>, count = 2): string[] {
  return largestEntries(allButOne, count).map(([name]) => name);
}

// The `count` largest entries, the largest first; of equal sizes, the first by name.
function largestEntries(
  sizes: Readonly<Record<string, number>>,
  count: number,
): [string, number][] {
  return Object.entries(sizes)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, count);
}

/** The middle value, or the mean of the two middle values; NaN for none. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}
