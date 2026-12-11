// The judgement of the restore in parts (the design of the area parts in
// docs/decisions/selectable-parts.md): a combination of the Proton base and
// some areas against the target with the whole restore (TR_full) where it
// has an area, and against the base alone where it has not. Everything here
// is pure: the captures come from the pipeline, and the containment of rules
// in the browser from `src/verify/containment.ts`.

import { BOX_NAMES, type Capture } from "../capture/model.ts";
import {
  type Comparison,
  compareCaptures,
  type Difference,
  withoutOwn,
} from "../compare/compare.ts";
import { AREA_PROPERTY, type AreaId } from "../generate/areas.ts";
import { AREA_IDS } from "../restore/choices.ts";
import { sameWindow, type WindowReport } from "./choices.ts";

/**
 * The names whose values are where and how large an element is laid out,
 * which in an area can follow the size of a neighbouring area: the box, and
 * the computed properties that resolve to it. Only names a capture records.
 */
export const LAYOUT_NAMES: ReadonlySet<string> = new Set([
  ...BOX_NAMES,
  "width",
  "height",
  "top",
  "right",
  "bottom",
  "left",
  "perspective-origin",
  "transform-origin",
  "grid-template-rows",
  "grid-template-columns",
]);

/**
 * How many elements of a combination's ticked areas may differ from the
 * whole restore in layout alone and still pass. Spike 2 measured 10 and 12
 * on Linux 162.0, in the sidebar scene, where the window's content and the
 * sidebar follow each other's size.
 */
export const EXCUSED_ELEMENTS = 16;

/** The area each element of a capture reports through `AREA_PROPERTY`, by key; empty where it has none. */
export function areaLabels(capture: Capture): ReadonlyMap<string, string> {
  const index = capture.properties.indexOf(AREA_PROPERTY);
  if (index < 0) throw new Error(`The capture did not record ${AREA_PROPERTY}.`);
  return new Map(
    capture.elements.map((element) => [
      element.key,
      (capture.values[element.style[index] as number] as string).trim(),
    ]),
  );
}

/**
 * The captures of the target in one state of one scene that combinations
 * are judged by, each as captured, with Yesterfox's own properties.
 */
export interface StateEvidence {
  /** Without a restore (T). */
  readonly target: Capture;
  /** With the whole restore (TR_full). */
  readonly whole: Capture;
  /** With the head and the base alone. */
  readonly colours: Capture;
  /**
   * With every part joined, where the state has one; its areas name those of
   * the whole restore's elements. Needed to judge a combination with areas.
   */
  readonly joined?: Capture;
}

/** What a capture of a combination is checked for against the whole restore's custom properties. */
export interface ColoursReport {
  /** Custom property values that the whole restore changes in the target; none would measure nothing. */
  readonly tokensChanged: number;
  /** Custom property values of the combination that differ from the whole restore's. */
  readonly differ: number;
  readonly first: readonly string[];
}

/**
 * R1: every custom property of every element of `capture` is the whole
 * restore's, in every area, whether ticked or not, and also in parts of the
 * window left to Nova. The whole restore must change some of them in this
 * state (R6), or the comparison would measure nothing. Also R4's check that
 * `capture` and every capture of the state record the same properties.
 */
export function assessColours(
  state: StateEvidence,
  capture: Capture,
): { problems: string[]; report: ColoursReport } {
  const tokens = compared(state.target, state.whole).differences.filter(isCustom);
  const differ = compared(state.whole, capture).differences.filter(isCustom);
  const problems = sameRecorded(state, capture);
  if (tokens.length === 0) {
    problems.push(
      "R6: the whole restore changes no custom property in this state, so comparing the base with it measures nothing.",
    );
  }
  if (differ.length > 0) {
    problems.push(
      `R1: custom property values differ from the whole restore's (${differ.length}): ${some(differ)}`,
    );
  }
  return {
    problems,
    report: { tokensChanged: tokens.length, differ: differ.length, first: first(differ) },
  };
}

/**
 * R5: the window with every part joined is the whole restore's, in every
 * value and box, layout included, once Yesterfox's own properties are left
 * out. Only where it holds may layout in a ticked area be excused.
 */
export function assessAll(state: StateEvidence): {
  holds: boolean;
  problems: string[];
  report: WindowReport;
} {
  if (!state.joined) throw new Error("Judging all parts joined needs their capture.");
  const { problems, report } = sameWindow(own(state.whole), own(state.joined), {
    target: own(state.target),
    restored: own(state.whole),
  });
  return { holds: problems.length === 0, problems: problems.map((p) => `R5: ${p}`), report };
}

/** What allows a layout value in a ticked area to differ from the whole restore's. */
export interface ExcuseGate {
  /** R5 holds in this scene and state. */
  readonly allJoinedHolds: boolean;
  /** R7 holds in this scene. */
  readonly containmentHolds: boolean;
}

/** How a combination's window compares, rule by rule. */
export interface CombinationReport {
  readonly ticked: readonly AreaId[];
  readonly colours: ColoursReport;
  /** R2: values in ticked areas that differ from the whole restore's, layout aside. */
  readonly inTicked: { readonly cells: number; readonly first: readonly string[] };
  /**
   * Layout values in ticked areas that differ from the whole restore's, on
   * how many elements, whether they were excused, and every one of them if
   * they were, the first few if not.
   */
  readonly layout: {
    readonly elements: number;
    readonly excused: boolean;
    readonly cells: readonly string[];
  };
  /** R3: values in unticked areas that differ from the base alone's, layout aside. */
  readonly inUnticked: {
    readonly cells: number;
    readonly first: readonly string[];
    /** Inherited from a parent whose value passed, and so not counted. */
    readonly exempt: number;
    /** Layout values that differ from the base alone's, which no rule judges. */
    readonly layout: number;
  };
  /** Elements that no rule changes and that are in no area, such as those of closed menus. */
  readonly unlabelledUnchanged: number;
}

/**
 * Judges the capture of a combination of the base and the areas `ticked`,
 * in one state:
 *
 * - R1, as `assessColours`;
 * - R2: on the elements of a ticked area, every value but a custom
 *   property's is the whole restore's. A layout value (`LAYOUT_NAMES`) that
 *   is not is excused only where `gate` says that R5 and R7 hold and the
 *   values on no more than `EXCUSED_ELEMENTS` elements differ, and every
 *   one is listed;
 * - R3: on the elements of an area not ticked, every value but a custom
 *   property's or a layout value is the base alone's, apart from an
 *   inherited property whose value is that of the element it inherits from,
 *   where that value passed;
 * - R4: the elements of the ticked areas are the whole restore's, those of
 *   the others the base alone's; every capture records the same
 *   properties, as `assessColours` checks; the window is the whole
 *   restore's size; and every element that differs between the target, the
 *   whole restore and the combination is in an area.
 *
 * An element's area is the one it reports in the combination's own capture.
 * The whole restore's elements are given theirs by all parts joined.
 */
export function assessCombination(
  state: StateEvidence,
  ticked: readonly AreaId[],
  capture: Capture,
  gate: ExcuseGate,
): { problems: string[]; report: CombinationReport } {
  if (ticked.length > 0 && !state.joined) {
    throw new Error(`Judging the areas ${ticked.join(", ")} needs all parts joined in that state.`);
  }
  const labels = areaLabels(capture);
  const isTicked = (key: string) => (ticked as readonly string[]).includes(labels.get(key) ?? "");
  const colours = assessColours(state, capture);
  const problems = [...colours.problems];

  // R2.
  const fromWhole = compared(state.whole, capture).differences.filter(
    (d) => !isCustom(d) && isTicked(d.key),
  );
  const tickedCells = fromWhole.filter((d) => !LAYOUT_NAMES.has(d.name));
  const layout = fromWhole.filter((d) => LAYOUT_NAMES.has(d.name));
  if (tickedCells.length > 0) {
    problems.push(
      `R2: values in ticked areas differ from the whole restore's (${tickedCells.length}): ${some(tickedCells)}`,
    );
  }
  const layoutElements = new Set(layout.map((d) => d.key)).size;
  const unexcused = [
    ...(gate.allJoinedHolds ? [] : ["all parts joined are not the whole restore here (R5)"]),
    ...(gate.containmentHolds ? [] : ["the rules of a part are not held to its area here (R7)"]),
    ...(layoutElements <= EXCUSED_ELEMENTS
      ? []
      : [`they are on more elements than ${EXCUSED_ELEMENTS} (${layoutElements})`]),
  ];
  const excused = layout.length > 0 && unexcused.length === 0;
  if (layout.length > 0 && !excused) {
    problems.push(
      `R2: layout values in ticked areas differ from the whole restore's (${layout.length}) and are not excused, since ${unexcused.join(" and ")}: ${some(layout)}`,
    );
  }

  // R3.
  const unticked = judgeUnticked(state, capture, isTicked);
  if (unticked.failed.length > 0) {
    problems.push(
      `R3: values in unticked areas differ from the base alone's (${unticked.failed.length}): ${some(unticked.failed)}`,
    );
  }

  // R4.
  const r4 = judgeElements(state, ticked, capture, labels);
  problems.push(...r4.problems.map((p) => `R4: ${p}`));

  return {
    problems,
    report: {
      ticked,
      colours: colours.report,
      inTicked: { cells: tickedCells.length, first: first(tickedCells) },
      layout: {
        elements: layoutElements,
        excused,
        cells: excused ? layout.map(describe) : first(layout),
      },
      inUnticked: {
        cells: unticked.failed.length,
        first: first(unticked.failed),
        exempt: unticked.exempt,
        layout: unticked.layout,
      },
      unlabelledUnchanged: r4.unlabelledUnchanged,
    },
  };
}

/** R3 on the elements of the areas not ticked. */
function judgeUnticked(
  state: StateEvidence,
  capture: Capture,
  isTicked: (key: string) => boolean,
): { failed: Difference[]; exempt: number; layout: number } {
  const id = (key: string, name: string) => `${key}\n${name}`;
  const fromWhole = new Set(
    compared(state.whole, capture).differences.map((d) => id(d.key, d.name)),
  );
  const fromColours = compared(state.colours, capture).differences.filter(
    (d) => !isCustom(d) && !isTicked(d.key),
  );
  const differs = new Set(fromColours.map((d) => id(d.key, d.name)));
  const inherited = new Set(capture.properties.filter((_, index) => capture.inherited[index]));
  const value = cellsOf(capture);
  const parentOf = new Map(
    capture.elements.map((element) => [element.key, capture.elements[element.parent]?.key]),
  );

  // Whether an element's value is inherited unchanged from a parent whose
  // value passed: a ticked area's against the whole restore, an unticked
  // area's against the base alone, or inherited so in its turn.
  const passed = new Map<string, boolean>();
  const passes = (key: string, name: string): boolean => {
    const known = passed.get(id(key, name));
    if (known !== undefined) return known;
    const result = isTicked(key)
      ? !fromWhole.has(id(key, name))
      : !differs.has(id(key, name)) || isExempt(key, name);
    passed.set(id(key, name), result);
    return result;
  };
  const isExempt = (key: string, name: string): boolean => {
    const parent = parentOf.get(key);
    return (
      inherited.has(name) &&
      parent !== undefined &&
      value(parent, name) === value(key, name) &&
      passes(parent, name)
    );
  };

  const failed: Difference[] = [];
  let exempt = 0;
  let layout = 0;
  for (const d of fromColours) {
    if (LAYOUT_NAMES.has(d.name)) layout++;
    else if (isExempt(d.key, d.name)) exempt++;
    else failed.push(d);
  }
  return { failed, exempt, layout };
}

/** R4: which elements the combination has, its size, and that whatever changes is in an area. */
function judgeElements(
  state: StateEvidence,
  ticked: readonly AreaId[],
  capture: Capture,
  labels: ReadonlyMap<string, string>,
): { problems: string[]; unlabelledUnchanged: number } {
  const inTicked = (label: string | undefined) =>
    (ticked as readonly string[]).includes(label ?? "");
  const joinedLabels = state.joined ? areaLabels(state.joined) : new Map<string, string>();
  const coloursLabels = areaLabels(state.colours);
  const problems: string[] = [];

  const keysOf = (of: Capture, where: (key: string) => boolean) =>
    new Set(of.elements.map((element) => element.key).filter(where));
  const sameKeys = (what: string, expected: Set<string>, got: Set<string>, reference: string) => {
    const missing = [...expected].filter((key) => !got.has(key));
    const extra = [...got].filter((key) => !expected.has(key));
    if (missing.length > 0 || extra.length > 0) {
      problems.push(
        `the elements of the ${what} areas are not ${reference}'s: missing ${missing.length}${listed(missing)}, more ${extra.length}${listed(extra)}.`,
      );
    }
  };
  sameKeys(
    "ticked",
    keysOf(state.whole, (key) => inTicked(joinedLabels.get(key))),
    keysOf(capture, (key) => inTicked(labels.get(key))),
    "the whole restore",
  );
  sameKeys(
    "unticked",
    keysOf(state.colours, (key) => !inTicked(coloursLabels.get(key))),
    keysOf(capture, (key) => !inTicked(labels.get(key))),
    "the base alone",
  );

  const size = (of: Capture) => `${of.state.width} by ${of.state.height}`;
  if (size(capture) !== size(state.whole)) {
    problems.push(`the window is ${size(capture)}; the whole restore's is ${size(state.whole)}.`);
  }

  const changed = new Set(
    [
      compared(state.target, state.whole),
      compared(state.whole, capture),
      compared(state.target, capture),
    ].flatMap((comparison) => comparison.differences.map((d) => d.key)),
  );
  const areaOf = (key: string) =>
    labels.get(key) ?? joinedLabels.get(key) ?? coloursLabels.get(key) ?? "";
  const isArea = (key: string) => (AREA_IDS as readonly string[]).includes(areaOf(key));
  const unlabelled = [...changed].filter((key) => !isArea(key));
  if (unlabelled.length > 0) {
    problems.push(
      `elements that differ between the target, the whole restore and this combination are in no area: ${unlabelled.length}${listed(unlabelled)}.`,
    );
  }
  const unlabelledUnchanged = capture.elements.filter(
    ({ key }) => !changed.has(key) && !isArea(key),
  ).length;
  return { problems, unlabelledUnchanged };
}

/** What each area's part changes over the base alone, over the states given. */
export interface PartsOwnReport {
  readonly owned: Readonly<
    Record<
      AreaId,
      {
        readonly cells: number;
        /** The properties it changes most often, most first. */
        readonly top: readonly { readonly name: string; readonly cells: number }[];
      }
    >
  >;
}

/**
 * R6: each area's part changes something that the base alone does not: in
 * at least one of `states`, a value on an element of the area differs
 * between the base alone and the whole restore, other than a custom
 * property's or a layout value, which R2 may excuse. An element's area is
 * the one it reports with all parts joined, or with the base alone where a
 * state has no capture of all parts joined. Also names the properties each
 * area changes most, which the site's description of the area must match,
 * and fails a state whose captures record different properties (R4).
 */
export function partsOwn(states: readonly StateEvidence[]): {
  problems: string[];
  report: PartsOwnReport;
} {
  const cells = new Map<AreaId, Map<string, number>>(AREA_IDS.map((id) => [id, new Map()]));
  const problems: string[] = [];
  for (const state of states) {
    problems.push(...sameRecorded(state));
    const labels = areaLabels(state.joined ?? state.colours);
    for (const d of compared(state.colours, state.whole).differences) {
      const byName = cells.get(labels.get(d.key) as AreaId);
      if (!byName || isCustom(d) || LAYOUT_NAMES.has(d.name)) continue;
      byName.set(d.name, (byName.get(d.name) ?? 0) + 1);
    }
  }
  const owned = {} as Record<AreaId, PartsOwnReport["owned"][AreaId]>;
  for (const [id, byName] of cells) {
    owned[id] = {
      cells: [...byName.values()].reduce((sum, count) => sum + count, 0),
      top: [...byName]
        .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
        .slice(0, TOP)
        .map(([name, count]) => ({ name, cells: count })),
    };
  }
  for (const id of AREA_IDS) {
    if (owned[id].cells > 0) continue;
    problems.push(
      `R6: the ${id} part changes nothing that the base alone does not, layout aside, in any state judged.`,
    );
  }
  return { problems, report: { owned } };
}

const TOP = 10;

/** Percentages, to one decimal. */
export interface ColoursShare {
  /** Of the values the whole restore changes, custom properties and layout aside, those the base alone gives. */
  readonly all: number;
  /** The same of colours: `color`, every `*-color`, `fill` and `stroke`. */
  readonly colour: number;
  /** The same of every other property. */
  readonly shape: number;
}

/**
 * How much of what the whole restore changes in a state the base alone
 * already brings. Throws if the whole restore changes no colour or no other
 * value there, or the state's captures record different properties, either
 * of which leaves a share without meaning.
 */
export function coloursShare(state: StateEvidence): ColoursShare {
  const recorded = sameRecorded(state);
  if (recorded.length > 0) throw new Error(recorded.join(" "));
  const id = (d: Difference) => `${d.key}\n${d.name}`;
  const changed = compared(state.target, state.whole).differences.filter(
    (d) => !isCustom(d) && !LAYOUT_NAMES.has(d.name),
  );
  const coloursKeys = new Set(state.colours.elements.map((element) => element.key));
  const notGiven = new Set(compared(state.colours, state.whole).differences.map(id));
  const given = (d: Difference) => coloursKeys.has(d.key) && !notGiven.has(id(d));
  const share = (cells: readonly Difference[], what: string) => {
    if (cells.length === 0) throw new Error(`The whole restore changes no ${what} in this state.`);
    return Math.round((1000 * cells.filter(given).length) / cells.length) / 10;
  };
  return {
    all: share(changed, "value"),
    colour: share(changed.filter(isColour), "colour"),
    shape: share(
      changed.filter((d) => !isColour(d)),
      "value other than a colour",
    ),
  };
}

function isColour(d: Difference): boolean {
  return (
    d.name === "color" || d.name.endsWith("-color") || d.name === "fill" || d.name === "stroke"
  );
}

/**
 * R4: `capture`, if given, and every capture of `state` record the whole
 * restore's properties, Yesterfox's own aside. A comparison passes over a
 * property that only one side records, so a rule would not judge it.
 */
function sameRecorded(state: StateEvidence, capture?: Capture): string[] {
  const expected = own(state.whole).properties.join("\n");
  const captures: [string, Capture | undefined][] = [
    ["target", state.target],
    ["base alone", state.colours],
    ["capture of all parts joined", state.joined],
    ["combination", capture],
  ];
  return captures
    .filter(([, of]) => of && own(of).properties.join("\n") !== expected)
    .map(([what]) => `R4: the ${what} recorded other properties than the whole restore.`);
}

function isCustom(d: Difference): boolean {
  return d.name.startsWith("--");
}

// The captures are large and each is compared with the same few others for
// every combination; a capture never changes once taken. What is cached for
// a capture, its copy without Yesterfox's own properties and its
// comparisons, lives as long as that capture object does, which is about
// twice the capture's size. A caller that keeps a capture after it needs
// these, as the judge in `src/verify/part-batches.ts` keeps the default
// states for R6, must keep a new object with the same contents instead
// (`forR6` there), or the run's heap holds them all to the end.
const owned = new WeakMap<Capture, Capture>();
function own(capture: Capture): Capture {
  let result = owned.get(capture);
  if (!result) {
    result = withoutOwn(capture);
    owned.set(capture, result);
  }
  return result;
}

const comparisons = new WeakMap<Capture, WeakMap<Capture, Comparison>>();
/** The comparison of two captures without Yesterfox's own properties. */
function compared(a: Capture, b: Capture): Comparison {
  let withA = comparisons.get(a);
  if (!withA) {
    withA = new WeakMap();
    comparisons.set(a, withA);
  }
  let result = withA.get(b);
  if (!result) {
    result = compareCaptures(own(a), own(b));
    withA.set(b, result);
  }
  return result;
}

/** A value of an element in a capture, by key and property name. */
function cellsOf(capture: Capture): (key: string, name: string) => string | undefined {
  const elements = new Map(capture.elements.map((element) => [element.key, element]));
  const indexOf = new Map(capture.properties.map((name, index) => [name, index]));
  return (key, name) => {
    const element = elements.get(key);
    const index = indexOf.get(name);
    if (!element || index === undefined) return undefined;
    return capture.values[element.style[index] as number];
  };
}

function describe(d: Difference): string {
  return `${d.key} ${d.name}: ${d.a} / ${d.b}`;
}

function first(differences: readonly Difference[]): string[] {
  return differences.slice(0, 10).map(describe);
}

function some(differences: readonly Difference[]): string {
  const more = differences.length > 3 ? ` and ${differences.length - 3} more` : "";
  return `${differences.slice(0, 3).map(describe).join("; ")}${more}.`;
}

function listed(keys: readonly string[]): string {
  if (keys.length === 0) return "";
  return ` (${keys.slice(0, 3).join(", ")}${keys.length > 3 ? ` and ${keys.length - 3} more` : ""})`;
}
