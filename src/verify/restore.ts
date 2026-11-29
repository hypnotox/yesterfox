// What a restore does, judged on the reference build, where Nova is the only
// thing that differs from Proton.

import type { Capture } from "../capture/model.ts";
import { compareCaptures, type Difference, isEmpty } from "../compare/compare.ts";
import {
  CLOSE_BUTTON_HEIGHT,
  PAGE_SHADOW,
  type Sentinel,
  TAB_BOX_HEIGHT,
  TAB_RADIUS,
} from "./instrument.ts";

// Known Nova differences that the restore undoes. If one is still there, the
// restore has stopped working, however empty the other checks are. The first
// three come back with the tokens; the shadow around the page is a rule of
// Nova's own, which only the rules for standard properties undo.
export const RESTORED: readonly Sentinel[] = [
  TAB_RADIUS,
  CLOSE_BUTTON_HEIGHT,
  TAB_BOX_HEIGHT,
  PAGE_SHADOW,
];

export interface RestoreEvidence {
  readonly proton: Capture;
  readonly nova: Capture;
  /** Proton with the restore installed. */
  readonly protonRestored: Capture;
  /** Nova with the restore installed. */
  readonly novaRestored: Capture;
}

export interface RestoreAssessment {
  /** What Nova changes, in standard properties and boxes. */
  readonly scope: readonly Difference[];
  /** What Nova changes and the restore does not put back. */
  readonly remaining: readonly Difference[];
  /** What the restore changes although Nova had not. */
  readonly sideEffects: readonly Difference[];
  /** What must not be: nothing if the restore can be relied on as far as it goes. */
  readonly problems: readonly string[];
}

const isTokenValue = (difference: Difference) => difference.name.startsWith("--");

/**
 * Requires that the restore changes nothing on Proton, that with it every
 * recorded token has Proton's value on every element, and that it puts back
 * the known differences. What it does not yet put back in standard
 * properties is listed, not objected to.
 */
export function assessRestore(evidence: RestoreEvidence): RestoreAssessment {
  const { proton, nova, protonRestored, novaRestored } = evidence;
  const problems: string[] = [];
  const id = (d: Difference) => `${d.key}\n${d.name}`;

  const onProton = compareCaptures(proton, protonRestored);
  if (!isEmpty(onProton)) {
    problems.push(`The restore changes Proton itself: ${describe(onProton.differences)}`);
  }

  const after = compareCaptures(proton, novaRestored);
  if (!isEmpty({ ...after, differences: [] })) {
    problems.push("Nova with the restore has other elements or properties than Proton.");
  }
  const wrongTokens = after.differences.filter(isTokenValue);
  if (wrongTokens.length > 0) {
    problems.push(`With the restore, tokens still differ from Proton's: ${describe(wrongTokens)}`);
  }

  const scope = compareCaptures(proton, nova).differences.filter((d) => !isTokenValue(d));
  const inScope = new Set(scope.map(id));
  const afterStandard = after.differences.filter((d) => !isTokenValue(d));
  const remaining = afterStandard.filter((d) => inScope.has(id(d)));
  const sideEffects = afterStandard.filter((d) => !inScope.has(id(d)));

  const stillDiffers = new Set(afterStandard.map(id));
  for (const sentinel of RESTORED) {
    const known = `${sentinel.key}\n${sentinel.name}`;
    if (!inScope.has(known)) {
      problems.push(
        `Nova does not change the ${sentinel.what} here, so nothing shows it being put back.`,
      );
    } else if (stillDiffers.has(known)) {
      problems.push(`The restore no longer puts back the ${sentinel.what}.`);
    }
  }
  return { scope, remaining, sideEffects, problems };
}

function describe(differences: readonly Difference[]): string {
  if (differences.length === 0) return "it has other elements or properties.";
  const short = (value: string) => (value.length > 60 ? `${value.slice(0, 60)}…` : value);
  const shown = differences
    .slice(0, 3)
    .map((d) => `${d.key} ${d.name}: ${short(d.a)} / ${short(d.b)}`);
  const more = differences.length > 3 ? ` and ${differences.length - 3} more` : "";
  return `${shown.join("; ")}${more}.`;
}
