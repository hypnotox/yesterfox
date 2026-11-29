// What a restore does, judged on the reference build, where Nova is the only
// thing that differs from Proton.

import type { Capture } from "../capture/model.ts";
import { compareCaptures, type Difference, isEmpty } from "../compare/compare.ts";
import { CLOSE_BUTTON_HEIGHT, type Sentinel, TAB_BOX_HEIGHT, TAB_RADIUS } from "./instrument.ts";

// Known Nova differences that the restore undoes. If one is still there, the
// restore has stopped working, however empty the other checks are.
export const RESTORED: readonly Sentinel[] = [TAB_RADIUS, CLOSE_BUTTON_HEIGHT, TAB_BOX_HEIGHT];

export interface RestoreEvidence {
  readonly proton: Capture;
  readonly nova: Capture;
  /** Proton with the restore installed. */
  readonly protonRestored: Capture;
  /** Nova with the restore installed. */
  readonly novaRestored: Capture;
}

export interface RestoreAssessment {
  /** What Nova changes. */
  readonly scope: readonly Difference[];
  /** What Nova changes and the restore does not put back. */
  readonly remaining: readonly Difference[];
  /** What the restore changes although Nova had not. */
  readonly sideEffects: readonly Difference[];
  /** What the restore changes on Proton itself. */
  readonly onProton: readonly Difference[];
  /** What must not be: nothing if the restore can be relied on as far as it goes. */
  readonly problems: readonly string[];
}

export function assessRestore(evidence: RestoreEvidence): RestoreAssessment {
  const { proton, nova, protonRestored, novaRestored } = evidence;
  const problems: string[] = [];
  const id = (d: Difference) => `${d.key}\n${d.name}`;

  const noop = compareCaptures(proton, protonRestored);
  if (!isEmpty(noop)) {
    problems.push(`The restore changes Proton itself: ${describe(noop.differences)}`);
  }

  const scope = compareCaptures(proton, nova).differences;
  const after = compareCaptures(proton, novaRestored);
  if (after.elementsOnlyInA.length + after.elementsOnlyInB.length > 0) {
    problems.push("Nova with the restore has other elements than Proton.");
  }
  const inScope = new Set(scope.map(id));
  const remaining = after.differences.filter((d) => inScope.has(id(d)));
  const sideEffects = after.differences.filter((d) => !inScope.has(id(d)));

  const stillDiffers = new Set(after.differences.map(id));
  for (const sentinel of RESTORED) {
    if (stillDiffers.has(`${sentinel.key}\n${sentinel.name}`)) {
      problems.push(`The restore no longer puts back the ${sentinel.what}.`);
    }
  }
  return { scope, remaining, sideEffects, onProton: noop.differences, problems };
}

function describe(differences: readonly Difference[]): string {
  if (differences.length === 0) return "it has other elements or properties.";
  const shown = differences.slice(0, 3).map((d) => `${d.key} ${d.name}: ${d.a} / ${d.b}`);
  const more = differences.length > 3 ? ` and ${differences.length - 3} more` : "";
  return `${shown.join("; ")}${more}.`;
}
