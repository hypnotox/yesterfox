// What a restore derived from 161 does to a later build, the target, judged
// with four captures: Proton and Nova of 161, and the target without and with
// the restore (docs/decisions/later-targets.md). On the target only Nova
// exists, so what Nova changes is read from 161, and
// what changed between 161 and the target besides is drift.

import { BOX_NAMES, type Capture } from "../capture/model.ts";
import {
  compareCaptures,
  type Difference,
  isEmpty,
  ownDifferences,
  type ResizedGroup,
  unpairedAcrossBuilds,
} from "../compare/compare.ts";
import { type Accepted, type AcceptedKind, accepting, type Where } from "./accepted.ts";
import type { Sentinel } from "./instrument.ts";
import { type Evidence, isTokenValue, NOTHING, objections, reachedIntoParts } from "./restore.ts";

export interface TargetEvidence {
  /** 161 with Nova off. */
  readonly proton: Capture;
  /** 161 with Nova on. */
  readonly nova: Capture;
  /** The target, where Nova is always on. */
  readonly target: Capture;
  /** The target with the restore installed. */
  readonly targetRestored: Capture;
  /**
   * For each element key of the target, the physical longhands that a rule
   * matching it there sets under a condition that holds only with Nova on.
   */
  readonly novaDeclared: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface TargetOptions {
  /**
   * Whether drift on a property that a Nova rule of the target sets fails,
   * unless an accepted difference takes it; the owner's answer (2026-12-09).
   * True if left out.
   */
  readonly gateNovaNew?: boolean;
}

/** Drift of one kind: how many differences change `name` from `a` in 161 to `b` in the target. */
export interface DriftGroup {
  readonly name: string;
  readonly a: string;
  readonly b: string;
  readonly count: number;
  /** The first few keys with this change. */
  readonly keys: readonly string[];
}

/** What changed between 161 with Nova and the target, outside the parts left to Nova; never a problem. */
export interface Drift {
  /** Differences in standard properties and boxes of paired keys, most frequent first. */
  readonly groups: readonly DriftGroup[];
  readonly elementsOnlyInNova: readonly string[];
  readonly elementsOnlyInTarget: readonly string[];
  readonly propertiesOnlyInNova: readonly string[];
  readonly propertiesOnlyInTarget: readonly string[];
  /** Keys both builds hold that may name different elements, and so are not compared. */
  readonly unpaired: readonly string[];
  readonly resizedGroups: readonly ResizedGroup[];
  readonly retagged: readonly string[];
}

export interface TargetAssessment {
  /** What Nova changes in 161, in standard properties and boxes outside the parts left to Nova. */
  readonly scope: readonly Difference[];
  /** (d) What Nova changes and the target with the restore still has otherwise than Proton, as elements' own differences; accepted or not. */
  readonly remaining: readonly Difference[];
  /** (e) What the restore changes on the target although Nova had not, and that is not Proton's. */
  readonly sideEffects: readonly Difference[];
  /** (f) What Nova changes on elements or properties that cannot be found or paired on the target, as elements' own differences; accepted or not. */
  readonly unjudged: readonly Difference[];
  /** (j) Drift that the restore leaves, on properties a Nova rule of the target sets; accepted or not, and a problem only if gated. */
  readonly novaNew: readonly Difference[];
  readonly drift: Drift;
  /** What the restore puts back to Proton's value where the target had drifted, as differences between the target without and with it. */
  readonly putBackOverDrift: readonly Difference[];
  /**
   * What the restore changes on the target where nothing compares it with
   * Proton: outside the parts left to Nova, on elements Proton lacks or that
   * cannot be paired, or in properties Proton lacks; as elements' own
   * differences between the target without and with it. Reported, never a
   * problem, for a hand review and as evidence for `gone` entries.
   */
  readonly restoredUnjudged: readonly Difference[];
  /** Tokens that differ between Proton and the target with the restore, as elements' own differences; reported, never a problem. */
  readonly tokensOffProton: readonly Difference[];
  readonly problems: readonly string[];
  readonly evidence: readonly Evidence[];
  /** Each accepted difference that took a difference here, once, as `accepting` names it. */
  readonly usedAccepted: readonly string[];
}

/**
 * Origins that follow the element's box: they default to its middle, so
 * they differ wherever its size does, which that size's own difference
 * already shows.
 */
const FOLLOWS_BOX: readonly string[] = ["perspective-origin", "transform-origin"];

const DRIFT_KEYS_SHOWN = 5;

/**
 * Requires of a target, with sets of (key, property) in standard properties
 * and boxes outside the parts left to Nova: S, what Nova changes in 161
 * (Proton against Nova); D, drift (Nova against the target); A, what still
 * differs (Proton against the target with the restore); and E, what the
 * restore changes (the target without and with it). Keys that may name
 * different elements in 161 and the target (`unpairedAcrossBuilds`) are
 * never compared across the builds.
 *
 * - (a) the restore adds and removes no element and property on the target;
 * - (b) inside the parts left to Nova, the tokens stay the target's;
 * - (c) inside those parts, the restore changes only what follows from the
 *   surroundings (`reachedIntoParts`);
 * - (d) A∩S is empty, apart from accepted `notRestored` entries;
 * - (e) A∩E minus S is empty, apart from origins that follow a box the
 *   restore resizes;
 * - (f) every (key, property) of S can be judged on the target: the key is
 *   in both target captures, paired, and not left to Nova there, and the
 *   target has the property, apart from accepted `gone` entries;
 * - (g) every `known` difference is in S, differs between Proton and the
 *   target, and is put back, on a key present and paired;
 * - (h) all four captures have one window size;
 * - (i) if 161 has marked parts, so does the target;
 * - (j) D∩A minus S and E, on a property `novaDeclared` names, apart from
 *   accepted `novaNew` entries, is empty if `gateNovaNew`.
 *
 * Unlike on 161 (`assessRestore`), the target with the restore is not
 * required to have Proton's elements and properties, since another build
 * adds and removes elements and properties of its own: those are drift, and
 * what Nova changes on them is unjudged (f). Nor is it required to have
 * Proton's tokens: tokens are compared only within the reference build
 * (docs/decisions/measured-verification.md), where the same restore's
 * tokens are checked; on the target they are reported as `tokensOffProton`.
 *
 * `accepted` is asked, as of `where`, for `notRestored`, `gone`, and
 * `novaNew` entries, the last also when Nova-new drift is not gated.
 */
export function assessTarget(
  evidence: TargetEvidence,
  known: readonly Sentinel[],
  accepted: readonly Accepted[],
  where: Where,
  options: TargetOptions = {},
): TargetAssessment {
  const { proton, nova, target, targetRestored, novaDeclared } = evidence;
  const gateNovaNew = options.gateNovaNew ?? true;
  const { problems, evidence: behind, object } = objections();
  const version = target.firefox.version;
  const PROTON = "Proton";
  const NOVA = `${nova.firefox.version} with Nova`;
  const TARGET = version;
  const TARGET_RESTORED = `${version} with the restore`;
  const id = (d: Pick<Difference, "key" | "name">) => `${d.key}\n${d.name}`;
  const ids = (differences: readonly Difference[]) => new Set(differences.map(id));

  const marked = (...captures: Capture[]) =>
    new Set(
      captures.flatMap((capture) =>
        capture.elements.filter((element) => element.marked).map((element) => element.key),
      ),
    );
  const leftToNova = marked(proton, nova, target, targetRestored);
  // S leaves out only what 161 leaves to Nova: what Nova changes on an
  // element that only the target marks is unjudged (f), not out of scope.
  const leftToNovaIn161 = marked(proton, nova);
  const elsewhere = (d: Difference) => !leftToNova.has(d.key);
  const pairing = unpairedAcrossBuilds(nova, target);
  const paired = (d: Difference) => !pairing.keys.has(d.key);
  const standard = (d: Difference) => !isTokenValue(d) && elsewhere(d);

  const usedAccepted = new Set<string>();
  const unaccepted = (kind: AcceptedKind) => {
    const take = accepting(accepted, where, kind);
    return (d: Difference) => {
      const use = take(d);
      if (use !== undefined) usedAccepted.add(use);
      return use === undefined;
    };
  };

  // (h) Boxes are compared across the four, so they need one window size.
  const sizes = [proton, nova, target, targetRestored].map(
    (capture) => `${capture.state.width}×${capture.state.height}`,
  );
  if (new Set(sizes).size > 1) {
    problems.push(
      `The four captures have other window sizes: ${[PROTON, NOVA, TARGET, TARGET_RESTORED]
        .map((name, index) => `${name} ${sizes[index]}`)
        .join(", ")}.`,
    );
  }

  // (i) Without its marks the target would have no parts left to Nova, and
  // every difference inside them would be judged as anywhere else.
  const hasMarks = (capture: Capture) => capture.elements.some((element) => element.marked);
  if ((hasMarks(proton) || hasMarks(nova)) && !(hasMarks(target) && hasMarks(targetRestored))) {
    problems.push(
      `The parts of the window left to Nova are marked in ${nova.firefox.version} but not in ${version}, so the mark no longer finds them.`,
    );
  }

  // (a) A stylesheet neither adds nor removes an element.
  const onTarget = compareCaptures(target, targetRestored);
  const otherThanTargets = { ...onTarget, differences: [] };
  if (!isEmpty(otherThanTargets)) {
    object(
      `${TARGET_RESTORED} has other elements or properties than ${TARGET}`,
      [TARGET, TARGET_RESTORED],
      otherThanTargets,
    );
  }
  // (b), (c) The parts left to Nova, within the target as on 161.
  const notTargets = onTarget.differences.filter((d) => !elsewhere(d) && isTokenValue(d));
  if (notTargets.length > 0) {
    object(
      `In a part of the window that is left to Nova, tokens differ from ${TARGET}'s`,
      [TARGET, TARGET_RESTORED],
      { differences: notTargets },
    );
  }
  const reached = reachedIntoParts(onTarget, target, leftToNova);
  if (reached.length > 0) {
    object(
      "The restore changes a part of the window that is left to Nova",
      [TARGET, TARGET_RESTORED],
      {
        differences: reached,
      },
    );
  }

  const scope = compareCaptures(proton, nova).differences.filter(
    (d) => !isTokenValue(d) && !leftToNovaIn161.has(d.key),
  );
  const inScope = ids(scope);
  const driftComparison = compareCaptures(nova, target);
  const drifted = driftComparison.differences.filter((d) => standard(d) && paired(d));
  const inDrift = ids(drifted);
  const after = compareCaptures(proton, targetRestored);
  const stillDiffers = after.differences.filter((d) => standard(d) && paired(d));
  const inAfter = ids(stillDiffers);
  const restoredHere = onTarget.differences.filter(standard);
  const inRestored = ids(restoredHere);

  // (g) A known difference counts as put back only where it can be seen:
  // on 161, on the target, and on an element both builds hold.
  const read = [proton, target, targetRestored].map(reader);
  const [inProton, inTarget, inTargetRestored] = read as [Read, Read, Read];
  for (const sentinel of known) {
    const { key, name, what } = sentinel;
    const restoredValue = inTargetRestored(key, name);
    if (inTarget(key, name) === undefined || restoredValue === undefined || pairing.keys.has(key)) {
      problems.push(
        `The ${what} cannot be found on ${version}, or not paired with ${nova.firefox.version}'s, so nothing shows it being put back.`,
      );
    } else if (!inScope.has(id(sentinel))) {
      problems.push(`Nova does not change the ${what} here, so nothing shows it being put back.`);
    } else if (inProton(key, name) === inTarget(key, name)) {
      problems.push(
        `${version} does not change the ${what}, so nothing shows it being put back there.`,
      );
    } else if (inProton(key, name) !== restoredValue) {
      problems.push(`The restore no longer puts back the ${what} on ${version}.`);
    } else if (sentinel.proton !== undefined && restoredValue !== sentinel.proton) {
      problems.push(
        `With the restore, the ${what} is ${restoredValue} on ${version} instead of Proton's ${sentinel.proton}.`,
      );
    }
  }

  // (e) What the restore changes and Nova had not, where it is not
  // Proton's. Putting Proton's value back over drift is not one. An origin
  // follows its box where the box's size differs from Proton's and the
  // restore resizes it, in either dimension: a box that only drifted does
  // not explain an origin the restore changes.
  const touched = stillDiffers.filter((d) => inRestored.has(id(d)) && !inScope.has(id(d)));
  const sized = (differences: readonly Difference[]) =>
    new Set(
      differences
        .filter((d) => d.name === "box.width" || d.name === "box.height")
        .map((d) => d.key),
    );
  const [resizedFromProton, resizedByRestore] = [sized(stillDiffers), sized(restoredHere)];
  const resized = new Set([...resizedFromProton].filter((key) => resizedByRestore.has(key)));
  const sideEffects = touched.filter((d) => !(FOLLOWS_BOX.includes(d.name) && resized.has(d.key)));
  if (sideEffects.length > 0) {
    object("The restore changes what Nova had not", [PROTON, TARGET_RESTORED], {
      differences: sideEffects,
    });
  }

  // (f) Nothing in scope passes merely because it could not be paired.
  const keysOf = (capture: Capture) => new Set(capture.elements.map((element) => element.key));
  const [targetKeys, restoredKeys] = [keysOf(target), keysOf(targetRestored)];
  const targetNames = new Set<string>([...BOX_NAMES, ...target.properties]);
  const judgeable = (d: Difference) =>
    targetKeys.has(d.key) &&
    restoredKeys.has(d.key) &&
    paired(d) &&
    !leftToNova.has(d.key) &&
    targetNames.has(d.name);
  const unjudged = ownDifferences(
    { ...NOTHING, differences: scope.filter((d) => !judgeable(d)) },
    proton,
  );
  const notJudged = unjudged.filter(unaccepted("gone"));
  if (notJudged.length > 0) {
    object("Nova's change cannot be judged on the target", [PROTON, NOVA], {
      differences: notJudged,
    });
  }

  // (d)
  const remaining = ownDifferences(
    { ...after, differences: stillDiffers.filter((d) => inScope.has(id(d))) },
    proton,
  );
  const notPutBack = remaining.filter(unaccepted("notRestored"));
  if (notPutBack.length > 0) {
    object("The restore does not put back what Nova changes", [PROTON, TARGET_RESTORED], {
      differences: notPutBack,
    });
  }

  // (j) Drift the restore leaves, where a Nova rule of the target is behind it.
  const inTouched = ids(touched);
  const novaNew = stillDiffers.filter(
    (d) =>
      inDrift.has(id(d)) &&
      !inScope.has(id(d)) &&
      !inTouched.has(id(d)) &&
      (novaDeclared.get(d.key)?.has(d.name) ?? false),
  );
  const notUndone = novaNew.filter(unaccepted("novaNew"));
  if (gateNovaNew && notUndone.length > 0) {
    object(
      `A Nova rule that ${version} has and ${nova.firefox.version} has not changes the window`,
      [PROTON, TARGET_RESTORED],
      { differences: notUndone },
    );
  }

  // What the restore changes where A cannot see it, so that no rule judges it.
  const protonKeys = keysOf(proton);
  const protonNames = new Set<string>([...BOX_NAMES, ...proton.properties]);
  const restoredUnjudged = ownDifferences({ ...NOTHING, differences: restoredHere }, target).filter(
    (d) => !paired(d) || !protonKeys.has(d.key) || !protonNames.has(d.name),
  );

  const elsewhereKey = (key: string) => !leftToNova.has(key);
  return {
    scope,
    remaining,
    sideEffects,
    unjudged,
    novaNew,
    drift: {
      groups: groupDrift(drifted),
      elementsOnlyInNova: driftComparison.elementsOnlyInA.filter(elsewhereKey),
      elementsOnlyInTarget: driftComparison.elementsOnlyInB.filter(elsewhereKey),
      propertiesOnlyInNova: driftComparison.propertiesOnlyInA,
      propertiesOnlyInTarget: driftComparison.propertiesOnlyInB,
      unpaired: [...pairing.keys],
      resizedGroups: pairing.groups,
      retagged: pairing.retagged,
    },
    putBackOverDrift: restoredHere.filter(
      (d) => paired(d) && inDrift.has(id(d)) && !inAfter.has(id(d)),
    ),
    restoredUnjudged,
    tokensOffProton: ownDifferences(
      {
        ...NOTHING,
        differences: after.differences.filter((d) => isTokenValue(d) && elsewhere(d) && paired(d)),
      },
      proton,
    ),
    problems,
    evidence: behind,
    usedAccepted: [...usedAccepted],
  };
}

/** Drift grouped by property and the two values, most frequent first. */
function groupDrift(differences: readonly Difference[]): DriftGroup[] {
  const groups = new Map<string, { name: string; a: string; b: string; keys: string[] }>();
  for (const d of differences) {
    const group = `${d.name}\n${d.a}\n${d.b}`;
    const found = groups.get(group) ?? { name: d.name, a: d.a, b: d.b, keys: [] };
    groups.set(group, found);
    found.keys.push(d.key);
  }
  return [...groups.values()]
    .map(({ keys, ...change }) => ({
      ...change,
      count: keys.length,
      keys: keys.slice(0, DRIFT_KEYS_SHOWN),
    }))
    .sort((x, y) => y.count - x.count);
}

/** The value a capture has for a key and a property or box name; undefined if it has not that element or property. */
type Read = (key: string, name: string) => string | undefined;

function reader(capture: Capture): Read {
  const elements = new Map(capture.elements.map((element) => [element.key, element]));
  const properties = new Map(capture.properties.map((name, index) => [name, index]));
  return (key, name) => {
    const element = elements.get(key);
    if (!element) return undefined;
    const box = (BOX_NAMES as readonly string[]).indexOf(name);
    if (box >= 0) return String(element.box[box]);
    const index = properties.get(name);
    return index === undefined ? undefined : capture.values[element.style[index] as number];
  };
}
