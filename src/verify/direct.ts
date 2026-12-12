// What a restore made for a target build does, judged directly against
// Proton: 161 with Nova off, against the target with the restore
// (docs/decisions/later-targets.md). Four captures of one scene and state go
// in: Proton and Proton with the restore, which must be the same (the
// No-op), and the target without and with the restore.

import { BOX_NAMES, type Capture } from "../capture/model.ts";
import {
  type AcrossBuilds,
  compareAcrossBuilds,
  type Known,
  type MovedUrl,
  type Used,
} from "../compare/across.ts";
import {
  type Comparison,
  compareCaptures,
  type Difference,
  isEmpty,
  ownDifferences,
} from "../compare/compare.ts";
import {
  type Accepted,
  type AcceptedKind,
  accepting,
  isWithin,
  restoring,
  type Where,
} from "./accepted.ts";
import type { Sentinel } from "./instrument.ts";
import {
  assessNoOp,
  type Evidence,
  isTokenValue,
  NOTHING,
  type NoOp,
  objections,
  reachedIntoParts,
  reader,
  type Unseen,
  unseenIn,
  unseenOn,
} from "./restore.ts";

export interface TargetEvidence {
  /** 161 with Nova off. */
  readonly proton: Capture;
  /** 161 with Nova off and the restore made for the target. */
  readonly protonRestored: Capture;
  /** The target, where Nova is always on. */
  readonly target: Capture;
  /** The target with the restore installed. */
  readonly targetRestored: Capture;
}

/** What the check knows, beside the captures, about one scene of one target. */
export interface TargetKnowledge {
  /** The known differences the restore must put back in the scene (`RESTORED_IN`). */
  readonly sentinels: readonly Sentinel[];
  readonly accepted: readonly Accepted[];
  /** The exceptions no user sees, of every target; those for the target's version apply. */
  readonly unseen: readonly Unseen[];
  /** What the target names otherwise than 161 (`KNOWN`). */
  readonly renames: Known;
  /** Target URLs that load what a 161 URL did. */
  readonly movedUrls: readonly MovedUrl[];
}

/**
 * How a difference between Proton and the target with the restore came
 * about, for whoever reads it; never a reason to pass:
 *
 * - `untouched`: the restore left the target's value;
 * - `changedNotToProton`: the restore changed it, but not to Proton's;
 * - `introduced`: the target has Proton's value, and the restore changed it.
 */
export type Label = "untouched" | "changedNotToProton" | "introduced";

/** A difference between Proton (`a`) and the target with the restore (`b`), as judged. */
export interface Judged extends Difference {
  readonly label: Label;
  /** The accepted difference that took it, as `accepting` names it. */
  readonly accepted?: string;
  /** Whether a row of `unseen` took it. */
  readonly unseen?: true;
}

/** An element that only Proton or only the target with the restore has, as judged. */
export interface Placed {
  readonly key: string;
  /** The outermost such element it is inside, or the key itself. */
  readonly root: string;
  /** The accepted difference that took it, as `accepting` names it. */
  readonly accepted?: string;
}

/** A difference made by the restore on an element only the target has. */
export interface Restored extends Difference {
  /** The `added` entry that lets the restore change the property, as `restoring` names it. */
  readonly accepted?: string;
}

export interface Structure {
  /** (s) Elements Proton has and the target with the restore has not, or not under the same key. */
  readonly gone: readonly Placed[];
  /** (s) Elements the target with the restore has and Proton has not, or not under the same key. */
  readonly added: readonly Placed[];
  /** Elements only one of them has, of a kind that is never drawn; reported, never judged (`NEVER_DRAWN`). */
  readonly neverDrawn: readonly string[];
  /** What the restore changes on the elements of `added`, the target against the target with it, as elements' own differences. */
  readonly restoredOnAdded: readonly Restored[];
}

export interface TargetAssessment {
  /** What the target changes against Proton, in standard properties and boxes outside the parts left to Nova, as elements' own differences. */
  readonly scope: readonly Difference[];
  /** (d) Where the target with the restore differs from Proton in standard properties and boxes, as elements' own differences; accepted or not. */
  readonly differences: readonly Judged[];
  /** (t) Where it differs from Proton in tokens that Proton has, as elements' own differences; accepted or not. */
  readonly tokens: readonly Judged[];
  /** Tokens that Proton lacks on an element and the target with the restore has; reported, never judged. */
  readonly tokensProtonLacks: readonly Difference[];
  readonly structure: Structure;
  readonly noOp: NoOp;
  readonly problems: readonly string[];
  readonly evidence: readonly Evidence[];
  /** Each accepted difference that took something here, once, as `accepting` and `restoring` name it. */
  readonly usedAccepted: readonly string[];
  /** The rows of `unseen` that took something, in the No-op or the comparison with the target. */
  readonly usedUnseen: readonly Unseen[];
  /** What the renames and moved URLs left out, in the comparisons of Proton with the target without and with the restore. */
  readonly used: readonly Used[];
}

/**
 * Origins that follow the element's box: they default to its middle, so
 * they differ wherever its size does, which that size's own difference
 * already shows.
 */
const FOLLOWS_BOX: readonly string[] = ["perspective-origin", "transform-origin"];

/**
 * Kinds of element that Firefox never draws, by the tag of their hint:
 * elements of this kind that only one build has are reported, not judged.
 * Keep this list short; every kind on it is judged nowhere.
 */
export const NEVER_DRAWN: readonly string[] = [
  "link",
  "command",
  "key",
  "keyset",
  "broadcaster",
  "observes",
  "script",
  "style",
  "template",
  "meta",
  "title",
];

const PSEUDO_ELEMENT = /::(?:before|after)$/;

/** What takes an added element inside a wrapper, in place of an accepted entry. */
export const INSIDE_WRAPPER = "inside a wrapper of WRAPPED";

/**
 * Requires of a target, outside the parts left to Nova, that the target with
 * the restore (TR) is Proton (P), compared across the builds with the
 * renames and moved URLs left out (`compareAcrossBuilds`), and that Proton
 * with the restore (PR) is Proton:
 *
 * - (a) the restore adds and removes no element and property on the target
 *   (T), apart from pseudo-elements outside the parts left to Nova: whether
 *   one is there follows from style, so (s) judges it against Proton, and
 *   on an element only TR has, as a change of its `content`;
 * - (b) inside the parts left to Nova, the tokens stay T's;
 * - (c) inside those parts, the restore changes only what follows from the
 *   surroundings (`reachedIntoParts`);
 * - (d) every own difference in standard properties and boxes between P and
 *   TR, on keys both hold paired, is taken by an accepted `notRestored`
 *   entry or a row of `unseen`. An origin is not one where the element's box
 *   size differs too. Since own differences are judged, an entry also takes
 *   what elements below inherit of the same change, and every other
 *   property of the element with the same two values as its `color`
 *   difference, such as the border and outline colours that follow it
 *   (`ownDifferences`);
 * - (t) likewise every own difference in tokens, where P has the token;
 * - (s) every key that only P has, or that cannot be paired, is taken by a
 *   `gone` entry, and every key that only TR has, or that cannot be paired,
 *   by an `added` entry, apart from kinds that are never drawn
 *   (`NEVER_DRAWN`). What the restore changes on such added keys, T against
 *   TR, is taken by the `added` entry's `restores`, boxes and the origins
 *   that follow them apart; a pseudo-element the restore removes or creates
 *   there is a change of `content` to or from `none`;
 * - (p) P and TR record the same properties;
 * - (g) every known difference is on a key P, T and TR hold paired, differs
 *   between P and T, and has P's value in TR; where it names Proton's or
 *   Nova's value, P and T have them;
 * - (h) all four captures have one window size;
 * - (i) if P has marked parts, so do T and TR;
 * - the No-op (`assessNoOp`): PR is P.
 *
 * Each difference of (d) and (t) is labelled by how it came about (`Label`).
 */
export function assessDirect(
  evidence: TargetEvidence,
  knowledge: TargetKnowledge,
  where: Where,
): TargetAssessment {
  const { proton, protonRestored, target, targetRestored } = evidence;
  const { sentinels, accepted, renames, movedUrls } = knowledge;
  const { problems, evidence: behind, object } = objections();
  const version = target.firefox.version;
  const PROTON = "Proton";
  const PROTON_RESTORED = "Proton with the restore";
  const TARGET = version;
  const TARGET_RESTORED = `${version} with the restore`;
  const id = (d: Pick<Difference, "key" | "name">) => `${d.key}\n${d.name}`;
  const unseen = unseenOn(knowledge.unseen, where.platform, version);

  const marked = (...captures: Capture[]) =>
    new Set(
      captures.flatMap((capture) =>
        capture.elements.filter((element) => element.marked).map((element) => element.key),
      ),
    );
  const leftToNova = marked(proton, target, targetRestored);
  const elsewhere = (key: string) => !leftToNova.has(key);

  const usedAccepted = new Set<string>();
  const take = (kind: AcceptedKind) => {
    const asked = accepting(accepted, where, kind);
    return (found: Pick<Difference, "key"> & Partial<Difference>) => {
      const use = asked(found);
      if (use !== undefined) usedAccepted.add(use);
      return use;
    };
  };

  // (h) Boxes are compared across the four, so they need one window size.
  const four = [proton, protonRestored, target, targetRestored];
  const sizes = four.map((capture) => `${capture.state.width}×${capture.state.height}`);
  if (new Set(sizes).size > 1) {
    problems.push(
      `The four captures have other window sizes: ${[
        PROTON,
        PROTON_RESTORED,
        TARGET,
        TARGET_RESTORED,
      ]
        .map((name, index) => `${name} ${sizes[index]}`)
        .join(", ")}.`,
    );
  }

  // (i) Without its marks the target would have no parts left to Nova, and
  // every difference inside them would be judged as anywhere else.
  const hasMarks = (capture: Capture) => capture.elements.some((element) => element.marked);
  if (hasMarks(proton) && !(hasMarks(target) && hasMarks(targetRestored))) {
    problems.push(
      `The parts of the window left to Nova are marked in ${proton.firefox.version} but not in ${version}, so the mark no longer finds them.`,
    );
  }

  // (a) A stylesheet neither adds nor removes an element. A pseudo-element
  // is there or not by its style: outside the parts left to Nova, (s) judges
  // it against Proton, or `restoredOn` on an added element, but inside them
  // the restore must leave it as the target has it.
  const onTarget = compareCaptures(target, targetRestored);
  const element = (key: string) => !PSEUDO_ELEMENT.test(key) || leftToNova.has(key);
  const otherThanTargets = {
    ...onTarget,
    elementsOnlyInA: onTarget.elementsOnlyInA.filter(element),
    elementsOnlyInB: onTarget.elementsOnlyInB.filter(element),
    differences: [],
  };
  if (!isEmpty(otherThanTargets)) {
    object(
      `${TARGET_RESTORED} has other elements or properties than ${TARGET}`,
      [TARGET, TARGET_RESTORED],
      otherThanTargets,
    );
  }
  // (b), (c) The parts left to Nova, within the target.
  const notTargets = onTarget.differences.filter((d) => !elsewhere(d.key) && isTokenValue(d));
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

  const across = (other: Capture): AcrossBuilds =>
    compareAcrossBuilds(proton, other, renames, movedUrls);
  const [scopeAcross, after] = [across(target), across(targetRestored)];
  const outside = (comparison: Comparison, token: boolean): Comparison => ({
    ...NOTHING,
    differences: comparison.differences.filter(
      (d) => elsewhere(d.key) && isTokenValue(d) === token,
    ),
  });
  const scope = ownDifferences(outside(scopeAcross.comparison, false), proton);
  const targetDiffers = new Set(scopeAcross.comparison.differences.map(id));
  const inTarget = reader(target);
  const label = (d: Difference): Label => {
    const value = inTarget(d.key, d.name);
    if (value === d.b) return "untouched";
    return value !== undefined && !targetDiffers.has(id(d)) ? "introduced" : "changedNotToProton";
  };
  const hidden = unseenIn(unseen, proton, targetRestored);
  const usedUnseen = new Set<Unseen>();
  const judge = (differences: readonly Difference[]): Judged[] => {
    const notRestored = take("notRestored");
    return differences.map((d) => {
      const judged = { ...d, label: label(d) };
      const row = hidden(d);
      if (row) {
        usedUnseen.add(row);
        return { ...judged, unseen: true };
      }
      const use = notRestored(d);
      return use === undefined ? judged : { ...judged, accepted: use };
    });
  };
  const taken = (d: Judged) => d.accepted !== undefined || d.unseen === true;

  // (d) An origin follows its box where the box's size differs too, which is
  // judged by itself.
  const own = ownDifferences(outside(after.comparison, false), proton);
  const resized = new Set(
    own.filter((d) => d.name === "box.width" || d.name === "box.height").map((d) => d.key),
  );
  const differences = judge(
    own.filter((d) => !(FOLLOWS_BOX.includes(d.name) && resized.has(d.key))),
  );
  const notProtons = differences.filter((d) => !taken(d));
  if (notProtons.length > 0) {
    object(`With the restore, ${TARGET} differs from Proton`, [PROTON, TARGET_RESTORED], {
      differences: notProtons,
    });
  }

  // (t) Tokens Proton lacks are reported: what they do shows in standard
  // properties.
  const ownTokens = ownDifferences(outside(after.comparison, true), proton);
  const tokens = judge(ownTokens.filter((d) => d.a !== ""));
  const notProtonTokens = tokens.filter((d) => !taken(d));
  if (notProtonTokens.length > 0) {
    object(
      `With the restore, tokens on ${TARGET} differ from Proton's`,
      [PROTON, TARGET_RESTORED],
      { differences: notProtonTokens },
    );
  }

  // (s) Elements gone or added, and what the restore does to those added.
  const structure = structureOf(after, proton, targetRestored, leftToNova, take);
  if (structure.gone.some((placed) => placed.accepted === undefined)) {
    object(`Proton has elements that ${TARGET_RESTORED} has not`, [PROTON, TARGET_RESTORED], {
      elementsOnlyInA: structure.gone.filter((p) => p.accepted === undefined).map((p) => p.key),
    });
  }
  if (structure.added.some((placed) => placed.accepted === undefined)) {
    object(`${TARGET_RESTORED} has elements that Proton has not`, [PROTON, TARGET_RESTORED], {
      elementsOnlyInB: structure.added.filter((p) => p.accepted === undefined).map((p) => p.key),
    });
  }
  const restoredOnAdded = restoredOn(structure.added, onTarget, target, targetRestored);
  const restores = restoring(accepted, where);
  const judgedOnAdded = restoredOnAdded.map((d): Restored => {
    const use = restores(d);
    if (use !== undefined) usedAccepted.add(use);
    return use === undefined ? d : { ...d, accepted: use };
  });
  const notRestores = judgedOnAdded.filter((d) => d.accepted === undefined);
  if (notRestores.length > 0) {
    object(`The restore changes elements that only ${TARGET} has`, [TARGET, TARGET_RESTORED], {
      differences: notRestores,
    });
  }

  // (p) A property only one build records is compared nowhere.
  const { propertiesOnlyInA, propertiesOnlyInB } = after.comparison;
  if (propertiesOnlyInA.length > 0 || propertiesOnlyInB.length > 0) {
    object(`Proton and ${TARGET_RESTORED} record other properties`, [PROTON, TARGET_RESTORED], {
      propertiesOnlyInA,
      propertiesOnlyInB,
    });
  }

  // (g) A known difference counts as put back only where it can be seen: on
  // a key all three hold, paired, that the target changes.
  const [inProton, inTargetRestored] = [reader(proton), reader(targetRestored)];
  const unpaired = (key: string) =>
    scopeAcross.unpaired.keys.has(key) || after.unpaired.keys.has(key);
  for (const { key, name, what, proton: protons, nova } of sentinels) {
    const [p, t, tr] = [inProton(key, name), inTarget(key, name), inTargetRestored(key, name)];
    if (p === undefined || t === undefined || tr === undefined || unpaired(key)) {
      problems.push(
        `The ${what} cannot be found on Proton, ${version} and ${version} with the restore, or not paired across them, so nothing shows it being put back.`,
      );
    } else if (p === t) {
      problems.push(`${version} does not change the ${what}, so nothing shows it being put back.`);
    } else if (tr !== p) {
      problems.push(`The restore no longer puts back the ${what} on ${version}.`);
    } else if ((protons !== undefined && p !== protons) || (nova !== undefined && t !== nova)) {
      problems.push(
        `The ${what} is ${p} on Proton and ${t} on ${version}, instead of ${protons ?? p} and ${nova ?? t}.`,
      );
    }
  }

  // The No-op, with the parts left to Nova as 161 marks them.
  const noOp = assessNoOp(proton, protonRestored, marked(proton, protonRestored), unseen);
  problems.push(...noOp.problems);
  behind.push(...noOp.evidence);
  for (const row of noOp.usedUnseen) usedUnseen.add(row);

  return {
    scope,
    differences,
    tokens,
    tokensProtonLacks: ownTokens.filter((d) => d.a === ""),
    structure: { ...structure, restoredOnAdded: judgedOnAdded },
    noOp,
    problems,
    evidence: behind,
    usedAccepted: [...usedAccepted],
    usedUnseen: [...usedUnseen],
    used: [scopeAcross.used, after.used],
  };
}

/**
 * The elements outside the parts left to Nova that only Proton or only the
 * target with the restore has, each with the outermost of them it is inside
 * and the entry that takes it; elements of a kind never drawn are set apart.
 */
function structureOf(
  after: AcrossBuilds,
  proton: Capture,
  targetRestored: Capture,
  leftToNova: ReadonlySet<string>,
  take: (kind: AcceptedKind) => (found: { key: string }) => string | undefined,
): Omit<Structure, "restoredOnAdded"> {
  const neverDrawn: string[] = [];
  const place = (keys: readonly string[], capture: Capture, kind: "gone" | "added") => {
    const hints = new Map(
      capture.elements.map((each) => [each.key, capture.values[each.hint] as string]),
    );
    const drawn = keys.filter((key) => {
      if (leftToNova.has(key)) return false;
      const tag = (hints.get(key) ?? "").split("[", 1)[0] as string;
      if (!NEVER_DRAWN.includes(tag)) return true;
      neverDrawn.push(key);
      return false;
    });
    const accepts = take(kind);
    // What a wrapper wraps is the target's own (`WRAPPED`); the restore must
    // still leave it as the target has it, which `restoredOn` judges.
    const wrappers = capture.elements.filter((each) => each.wrapper).map((each) => each.key);
    // Not the wrapper's own pseudo-elements, which are drawn on the element
    // it stands for and are judged with it.
    const wrapped = (key: string) =>
      kind === "added" &&
      wrappers.some((wrapper) => key.startsWith(`${wrapper}/`) || key.startsWith(`${wrapper}>>`));
    return drawn.map((key): Placed => {
      const root = drawn.find((other) => isWithin(key, other)) ?? key;
      if (wrapped(key)) return { key, root, accepted: INSIDE_WRAPPER };
      const use = accepts({ key });
      return use === undefined ? { key, root } : { key, root, accepted: use };
    });
  };
  const { elementsOnlyInA, elementsOnlyInB } = after.comparison;
  return {
    gone: place(elementsOnlyInA, proton, "gone"),
    added: place(elementsOnlyInB, targetRestored, "added"),
    neverDrawn,
  };
}

/**
 * What the restore changes on added elements, the target against the target
 * with the restore, as elements' own differences. Boxes are left out, and
 * origins where the box's size differs: they follow from the element's
 * properties and its surroundings, which are judged by themselves. Their
 * `width` and `height` are judged all the same: Firefox resolves them to the
 * sizes used, so they differ wherever the box's size does, but they are also
 * what a rule that sets a size changes. A pseudo-element that the restore
 * removes or creates there is a change of its `content` to or from `none`,
 * as a capture records only those that have content.
 */
function restoredOn(
  added: readonly Placed[],
  onTarget: Comparison,
  target: Capture,
  targetRestored: Capture,
): readonly Difference[] {
  const keys = new Set(added.map((placed) => placed.key));
  const onAdded = (key: string) => keys.has(key) || keys.has(key.replace(PSEUDO_ELEMENT, ""));
  // Own differences are found among all of them, so that what an added
  // element inherits from one the restore changed around it is not its own.
  const own = ownDifferences(onTarget, target).filter((d) => keys.has(d.key));
  const resized = new Set(
    own.filter((d) => d.name === "box.width" || d.name === "box.height").map((d) => d.key),
  );
  // The `content` of each pseudo-element on an added element that only one
  // of the two captures has.
  const content = (capture: Capture, only: readonly string[]) => {
    const read = reader(capture);
    return only
      .filter((key) => PSEUDO_ELEMENT.test(key) && onAdded(key))
      .map((key) => [key, read(key, "content") ?? ""] as const);
  };
  return [
    ...own.filter(
      (d) =>
        !(BOX_NAMES as readonly string[]).includes(d.name) &&
        !(FOLLOWS_BOX.includes(d.name) && resized.has(d.key)),
    ),
    ...content(target, onTarget.elementsOnlyInA).map(([key, a]) => ({
      key,
      name: "content",
      a,
      b: "none",
    })),
    ...content(targetRestored, onTarget.elementsOnlyInB).map(([key, b]) => ({
      key,
      name: "content",
      a: "none",
      b,
    })),
  ];
}
