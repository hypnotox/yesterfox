// The check of the restore in parts in the target (the design of the area
// parts in docs/decisions/selectable-parts.md): which combinations of the
// base and the areas are captured in which states, in what order, and how
// each capture is judged as it comes, by the rules of `src/verify/parts.ts`
// and `src/verify/containment.ts`. The pipeline (`src/verify-restore.ts`)
// writes the sheets, captures the whole restore, and times the parts.

import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { captureWindow } from "../capture/capture.ts";
import type { Capture } from "../capture/model.ts";
import { withoutOwn } from "../compare/compare.ts";
import type { Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import { allEnded } from "../firefox/session.ts";
import { AREA_IDS, type AreaId, CHROME_PARTS } from "../restore/choices.ts";
import { assembleStylesheets, type JoinedSelection, type Restore } from "../restore/restore.ts";
import { askJoined, assessContainment, type JoinedAnswers } from "./containment.ts";
import { checkLoaded } from "./loaded.ts";
import {
  areaLabels,
  assessAll,
  assessCombination,
  type ColoursShare,
  coloursShare,
  type ExcuseGate,
  type PartsOwnReport,
  partsOwn,
  type StateEvidence,
} from "./parts.ts";
import { assessNoOp, type Unseen } from "./restore.ts";
import { statesIn } from "./states.ts";

/** The key of the `userChrome.css` of the base and the areas `ticked`: their ids in `CHROME_PARTS`' order, joined with `+`. */
export function keyOf(ticked: readonly AreaId[]): string {
  return CHROME_PARTS.filter((id) => id === "colours" || ticked.includes(id)).join("+");
}

/** The key of every area joined, which the site serves as the whole restore's `userChrome.css`. */
export const ALL_AREAS = keyOf(AREA_IDS);

/** Every set of areas, none and all included, each in `AREA_IDS`' order: 32 for five areas. */
export function everyMix(): AreaId[][] {
  const mixes: AreaId[][] = [];
  for (let bits = 0; bits < 2 ** AREA_IDS.length; bits++) {
    mixes.push(AREA_IDS.filter((_, index) => (bits >> index) & 1));
  }
  return mixes.sort((a, b) => a.length - b.length || keyOf(a).localeCompare(keyOf(b)));
}

/** One capture of the sample: a combination of the base and some areas, in one state of one scene. */
export interface Sampled {
  readonly ticked: readonly AreaId[];
  readonly scene: string;
  readonly state: string;
  /** The target, or the reference build, on which the base alone must change nothing. */
  readonly on: "target" | "reference";
  /** Whether a picture of the window is kept for a person to look at. */
  readonly picture: boolean;
}

/** The areas each scene opens beside the idle window's, which are captured there alone. */
export const SCENE_AREAS: Readonly<Record<string, readonly AreaId[]>> = {
  urlbarResults: ["urlbar", "window"],
  splitViewNotification: ["tabs", "window"],
  sidebarOpen: ["sidebar", "window"],
};

/** The states other than a scene's default in which the base alone is captured, in the idle window. */
export const BASE_STATES: readonly string[] = ["compact", "dark", "alpenglow"];

/**
 * What the check captures, in order (plan §2.4): the base alone in the idle
 * window's other states and on the reference build; in the idle window's
 * default state the base alone and every mix of areas; and in each other
 * scene's default the base alone, every area joined, and the areas the
 * scene opens, each alone. In each state the base alone comes first and
 * every area joined second, since every other combination is judged against
 * both. The states judged by the base alone come first so that the judge
 * can let go of their captures early.
 */
export function partsSample(): Sampled[] {
  const at = (scene: string, state: string, ticked: readonly AreaId[], picture = false) => ({
    ticked,
    scene,
    state,
    on: "target" as const,
    picture,
  });
  const mixes = everyMix().filter((mix) => mix.length > 0 && mix.length < AREA_IDS.length);
  const sample: Sampled[] = [
    ...BASE_STATES.map((state) => at("idle", state, [])),
    { ...at("idle", "default", []), on: "reference" },
    at("idle", "default", [], true),
    at("idle", "default", AREA_IDS),
    ...mixes.map((mix) => at("idle", "default", mix, mix.length === 1)),
  ];
  for (const [scene, areas] of Object.entries(SCENE_AREAS)) {
    sample.push(
      at(scene, "default", [], true),
      at(scene, "default", AREA_IDS),
      ...areas.map((area) => at(scene, "default", [area])),
    );
  }
  return sample;
}

/** `items` in batches of `size`, in order; browsers of one batch run at once. */
export function batchesOf<T>(items: readonly T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let first = 0; first < items.length; first += size) {
    batches.push(items.slice(first, first + size));
  }
  return batches;
}

/** The name of a state of a scene, as reports and `checked` name it. */
export const stateName = (scene: string, state: string) => `${scene}/${state}`;

/** What the judge of the parts is given besides the captures of combinations. */
export interface PartsEvidence {
  /** The target without a restore and with the whole restore, by `stateName`, from the full check. */
  readonly whole: ReadonlyMap<string, { readonly target: Capture; readonly whole: Capture }>;
  /** Every part joined, as captured: its text and the lines of each part (R7, the load check). */
  readonly allJoined: JoinedSelection;
  /** For every property name, the longhands a declaration of it sets in the target. */
  readonly longhands: Readonly<Record<string, readonly string[]>>;
  /** The reference build without a restore in the idle window's default state, for the No-op. */
  readonly reference: {
    readonly version: string;
    readonly proton: Capture;
    /** The rows of the unseen exception in effect on this system and target. */
    readonly unseen: readonly Unseen[];
  };
}

/** What one state's captures of combinations came to. */
export interface StateReport {
  /** All parts joined (R5, R7, the load check where asked, and how many elements each area has). */
  allJoined?: {
    readonly holds: boolean;
    readonly window: ReturnType<typeof assessAll>["report"];
    readonly containment: ReturnType<typeof assessContainment>["report"];
    readonly loaded?: readonly string[];
    readonly areas: Readonly<Record<string, number>>;
  };
  /** Each combination, by key. */
  readonly combinations: Record<string, ReturnType<typeof assessCombination>["report"]>;
  /** The No-op of the base alone on the reference build. */
  noOp?: {
    readonly differences: number;
    readonly elementsOnlyOne: number;
    /** Of `differences`, those in tokens Proton lacks, which are reported, not judged. */
    readonly tokensProtonLacks: number;
  };
}

/** What the judge holds of one state while its captures come, and until R6 for a state with every part joined. */
interface StateRecord {
  evidence?: { target: Capture; whole: Capture; colours?: Capture; joined?: Capture } | undefined;
  gate?: ExcuseGate;
  /** How many of the state's captures in the sample are still to come. */
  pending: number;
  readonly report: StateReport;
}

/** The result of every judged capture. */
export interface PartsResult {
  readonly problems: readonly string[];
  /** By `stateName`. */
  readonly states: Readonly<Record<string, StateReport>>;
  /**
   * By key, the states of the target each joined `userChrome.css` was judged
   * in, every part joined aside, which the site never serves.
   */
  readonly checked: Readonly<Record<string, readonly string[]>>;
  /** The states every part joined was judged in, against the whole restore (R5) and for containment (R7). */
  readonly allJoined: readonly string[];
  readonly owned: PartsOwnReport["owned"];
  /** Of the idle window's default state. */
  readonly coloursShare: ColoursShare;
}

/**
 * Judges the captures of `sample` one at a time, in its order, holding of
 * each state only what later captures are judged by: the base alone and
 * every part joined. It takes the captures of `evidence` over and lets go of
 * a state's once its last capture is judged, or, for a state with every
 * part joined, once R6 is judged, since the captures are large. `add` gives
 * the problems of one capture, each prefixed `parts <key>, <scene>,
 * <state>:`, and throws if a combination comes before what it is judged by;
 * `finish` judges what spans the states (R6) and gives every report.
 */
export function partsJudge(
  evidence: PartsEvidence,
  sample: readonly Sampled[],
): {
  add(sampled: Sampled, capture: Capture & { readonly after?: JoinedAnswers }): string[];
  finish(): PartsResult;
} {
  const { allJoined: joinedSheet, longhands } = evidence;
  const { version, unseen } = evidence.reference;
  const wholes = new Map(evidence.whole);
  let proton: Capture | undefined = evidence.reference.proton;
  const expected = new Map<string, number>();
  for (const each of sample) {
    if (each.on === "target") {
      const name = stateName(each.scene, each.state);
      expected.set(name, (expected.get(name) ?? 0) + 1);
    }
  }
  const records = new Map<string, StateRecord>();
  const checked: Record<string, string[]> = {};
  const allJoinedIn: string[] = [];
  const problems: string[] = [];
  let share: ColoursShare | undefined;

  const recordOf = (name: string): StateRecord => {
    const known = records.get(name);
    if (known) return known;
    const whole = wholes.get(name);
    if (!whole) throw new Error(`The full check did not keep the target's captures of ${name}.`);
    wholes.delete(name);
    const record = {
      evidence: { ...whole },
      pending: expected.get(name) ?? 0,
      report: { combinations: {} },
    };
    records.set(name, record);
    return record;
  };
  const evidenceOf = (name: string, record: StateRecord) => {
    if (!record.evidence || record.pending <= 0)
      throw new Error(`Every capture of ${name} in the sample was judged already.`);
    return record.evidence;
  };

  const noOp = (sampled: Sampled, capture: Capture): string[] => {
    if (!proton) throw new Error("The base alone is judged on the reference build once.");
    // As the full check's No-op: what is marked as left to Nova in either.
    const leftToNova = new Set(
      [proton, capture].flatMap((each) =>
        each.elements.filter((element) => element.marked).map((element) => element.key),
      ),
    );
    const judged = assessNoOp(withoutOwn(proton), withoutOwn(capture), leftToNova, unseen);
    proton = undefined;
    const record = recordOf(stateName(sampled.scene, sampled.state));
    record.report.noOp = {
      differences: judged.changed.differences.length,
      elementsOnlyOne:
        judged.changed.elementsOnlyInA.length + judged.changed.elementsOnlyInB.length,
      tokensProtonLacks: judged.tokensProtonLacks.length,
    };
    return [...judged.problems];
  };

  const allJoined = (
    name: string,
    record: StateRecord,
    capture: Capture & { readonly after?: JoinedAnswers },
  ): string[] => {
    const held = evidenceOf(name, record);
    if (!held.colours) throw new Error(`Every part joined in ${name} came before the base alone.`);
    if (!capture.after)
      throw new Error(`Every part joined in ${name} was captured without asking for its rules.`);
    held.joined = capture;
    const all = assessAll(held as StateEvidence);
    const containment = assessContainment(capture, capture.after.rules, joinedSheet.ranges);
    // Once, where the window holds the most of what every part loads.
    const loaded =
      name === stateName("idle", "default")
        ? checkLoaded(joinedSheet.text, capture.after.loaded, longhands)
        : undefined;
    record.gate = {
      allJoinedHolds: all.holds,
      containmentHolds: containment.problems.length === 0,
    };
    record.report.allJoined = {
      holds: all.holds,
      window: all.report,
      containment: containment.report,
      ...(loaded ? { loaded } : {}),
      areas: census(capture),
    };
    return [
      ...all.problems,
      ...containment.problems,
      ...(loaded ?? []).map((problem) => `loaded: ${problem}`),
    ];
  };

  return {
    add(sampled, capture) {
      const key = keyOf(sampled.ticked);
      const where = stateName(sampled.scene, sampled.state);
      let found: string[];
      if (sampled.on === "reference") {
        if (sampled.ticked.length > 0)
          throw new Error("Only the base alone is judged on the reference build.");
        found = noOp(sampled, capture);
        const prefixed = found.map(
          (problem) => `parts ${key}, ${sampled.scene}, ${sampled.state} on ${version}: ${problem}`,
        );
        problems.push(...prefixed);
        return prefixed;
      }
      const record = recordOf(where);
      const held = evidenceOf(where, record);
      if (sampled.ticked.length === 0) {
        held.colours = capture;
        found = [];
        if (where === stateName("idle", "default")) share = coloursShare(held as StateEvidence);
      } else if (sampled.ticked.length === AREA_IDS.length) {
        found = allJoined(where, record, capture);
      } else if (!held.colours || !record.gate) {
        throw new Error(
          `The combination ${key} in ${where} came before the base alone or every part joined.`,
        );
      } else {
        found = [];
      }
      // The base alone is judged as a combination of no area, and every part
      // joined as one of every area, besides what is asked of them above.
      const gate = record.gate ?? { allJoinedHolds: false, containmentHolds: false };
      const judged = assessCombination(held as StateEvidence, sampled.ticked, capture, gate);
      record.report.combinations[key] = judged.report;
      record.pending--;
      if (record.pending <= 0) record.evidence = held.joined ? forR6(held) : undefined;
      if (sampled.ticked.length < AREA_IDS.length) checked[key] = [...(checked[key] ?? []), where];
      else allJoinedIn.push(where);
      const prefixed = [...found, ...judged.problems].map(
        (problem) => `parts ${key}, ${sampled.scene}, ${sampled.state}: ${problem}`,
      );
      problems.push(...prefixed);
      return prefixed;
    },
    finish() {
      const joined = [...records.values()]
        .flatMap((record) => record.evidence ?? [])
        .filter(
          (state): state is StateEvidence & { joined: Capture } =>
            state.joined !== undefined && state.colours !== undefined,
        );
      if (joined.length === 0) throw new Error("No state captured every part joined.");
      if (!share)
        throw new Error("The base alone was not captured in the idle window's default state.");
      const own = partsOwn(joined);
      for (const record of records.values()) record.evidence = undefined;
      return {
        problems: [...problems, ...own.problems.map((problem) => `parts: ${problem}`)],
        states: Object.fromEntries([...records].map(([name, record]) => [name, record.report])),
        checked,
        allJoined: allJoinedIn,
        owned: own.report.owned,
        coloursShare: share,
      };
    },
  };
}

/**
 * The captures of a state that R6 still needs, as new objects that share
 * their contents: what `src/verify/parts.ts` derived from the originals,
 * copies without Yesterfox's own properties and comparisons, which it caches
 * by the capture, can then be let go until R6 asks for it again.
 */
function forR6(held: NonNullable<StateRecord["evidence"]>): NonNullable<StateRecord["evidence"]> {
  const { target, whole, colours, joined } = held;
  return {
    target: { ...target },
    whole: { ...whole },
    ...(colours ? { colours: { ...colours } } : {}),
    ...(joined ? { joined: { ...joined } } : {}),
  };
}

/** How many elements of a capture name each area, and how many none. */
function census(capture: Capture): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const label of areaLabels(capture).values()) {
    const area = label || "none";
    counts[area] = (counts[area] ?? 0) + 1;
  }
  return counts;
}

/** The `userContent.css` of every combination: without rules, as a zip without the icons ships it. */
const NO_ICONS = assembleStylesheets({ chrome: [], content: [] }).userContent;

/**
 * Writes the joined `userChrome.css` of the combination `key`, with a
 * `userContent.css` without rules, into its own folder under `dir`, as a
 * restore to install whose markers are the join's.
 */
export async function writeSelection(
  dir: string,
  key: string,
  joined: JoinedSelection,
): Promise<Restore> {
  const folder = join(dir, key);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "userChrome.css"), joined.text);
  await writeFile(join(folder, "userContent.css"), NO_ICONS);
  const sha = createHash("sha256").update(joined.text).digest("hex").slice(0, 12);
  return { dir: folder, marker: `parts-${key}-${sha}`, markers: joined.markers };
}

/** What `capturePartBatches` needs to start and judge each browser of the sample. */
export interface PartBatches {
  readonly platform: Platform;
  readonly binaries: { readonly target: string; readonly reference: string };
  /** The written restore of every combination, by key. */
  readonly selections: ReadonlyMap<string, Restore>;
  /** Custom properties every capture records beside the standard ones, as the full check's did. */
  readonly alsoRecord: readonly string[];
  /** The selector of the parts left to Nova, as the full check marks them. */
  readonly mark: string;
  /** Where pictures go. */
  readonly shotsDir: string;
  /**
   * Throws unless a capture is of the build it should be, and returns it as
   * the run compares it, with the target's wrapped elements keyed as the
   * reference build's (`rekeyWrapped`).
   */
  readonly asBuild: (capture: Capture, on: Sampled["on"]) => Capture;
}

/**
 * Captures every combination of `sample` in batches of four browsers at
 * once and hands each capture to `judge` as its batch ends, in the order of
 * the sample. A browser with every part joined is also asked which rules
 * match each element and what it took of the sheet (`askJoined`).
 */
export async function capturePartBatches(
  run: PartBatches,
  sample: readonly Sampled[],
  judge: ReturnType<typeof partsJudge>,
): Promise<void> {
  for (const [index, batch] of batchesOf(sample, 4).entries()) {
    const started = Date.now();
    const captured = await allEnded(
      batch.map((sampled) => {
        const key = keyOf(sampled.ticked);
        const restore = run.selections.get(key);
        const state = statesIn(sampled.scene)[sampled.state];
        if (!restore || !state)
          throw new Error(`Nothing to capture for ${key} in ${sampled.scene}, ${sampled.state}.`);
        const scene = SCENES[sampled.scene];
        const config = {
          ...state,
          nova: sampled.on === "target",
          ...(scene ? { scene } : {}),
          restore,
        };
        const binary = run.binaries[sampled.on];
        const screenshot = sampled.picture
          ? { screenshot: join(run.shotsDir, `parts-${sampled.scene}-${sampled.state}-${key}.png`) }
          : {};
        return sampled.ticked.length === AREA_IDS.length
          ? captureWindow(binary, run.platform, config, run.alsoRecord, run.mark, {
              ...screenshot,
              after: askJoined,
            })
          : captureWindow(binary, run.platform, config, run.alsoRecord, run.mark, screenshot);
      }),
    );
    for (const [at, sampled] of batch.entries()) {
      const raw = captured[at] as Capture & { after?: JoinedAnswers };
      captured[at] = undefined as never;
      const asCompared = run.asBuild(raw, sampled.on);
      const capture =
        raw.after === undefined
          ? asCompared
          : { ...asCompared, after: rekeyAnswers(raw.after, raw, asCompared) };
      judge.add(sampled, capture);
    }
    // The captures are large; the heap tells how close a run came to Node's
    // limit, after a collection where Node exposes one (--expose-gc).
    (globalThis as { gc?: () => void }).gc?.();
    const heap = process.memoryUsage().heapUsed / 2 ** 20;
    console.log(
      `Parts, batch ${index + 1}: ${((Date.now() - started) / 1000).toFixed(1)} s, heap ${heap.toFixed(0)} MiB`,
    );
  }
}

/**
 * The answers asked of a captured window, keyed as `asCompared` keys its
 * elements where `asBuild` keyed them otherwise than the capture did.
 */
export function rekeyAnswers(
  answers: JoinedAnswers,
  raw: Capture,
  asCompared: Capture,
): JoinedAnswers {
  if (raw === asCompared) return answers;
  const keyOf = new Map(
    raw.elements.map((element, index) => [
      element.key,
      asCompared.elements[index]?.key ?? element.key,
    ]),
  );
  const rekey = (key: string) => keyOf.get(key) ?? key;
  const { rules } = answers;
  return {
    ...answers,
    rules: {
      keys: rules.keys.map(rekey),
      lines: Object.fromEntries(
        Object.entries(rules.lines).map(([key, lines]) => [rekey(key), lines]),
      ),
      unread: rules.unread.map(rekey),
    },
  };
}
