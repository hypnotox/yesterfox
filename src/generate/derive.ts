// What the restore consists of: its parts, in the order of their priority,
// derived from one probe of the reference build.

import type { Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import type { RestorePart } from "../restore/restore.ts";
import { derivePropertyRestore, type PropertyRestore } from "./properties.ts";
import { probeSheets, type SheetProbe, sheetOccurrences } from "./sheets.ts";
import { BUILT_DIFFERENTLY } from "./structure.ts";
import { deriveTokenRestore, type TokenRestore } from "./tokens.ts";

export interface DerivedRestore {
  /** The parts of the stylesheet, lowest priority first. */
  readonly parts: readonly RestorePart[];
  /** Every token the restore bears on, for a check to record. */
  readonly tokens: readonly string[];
  /** What each part did and could not do. */
  readonly report: {
    readonly tokens: TokenRestore["report"];
    readonly properties: PropertyRestore["report"];
  };
}

/** Derives every part of the restore from what was probed. */
export function deriveRestore(probe: SheetProbe): DerivedRestore {
  const occurrences = sheetOccurrences(probe);
  const reach = { ...probe, builtDifferently: BUILT_DIFFERENTLY };
  const tokens = deriveTokenRestore(occurrences, reach);
  const properties = derivePropertyRestore(occurrences, reach);
  return {
    parts: [tokens, properties],
    tokens: tokens.tokens,
    report: { tokens: tokens.report, properties: properties.report },
  };
}

/**
 * Asks the given build which stylesheets its window loads, in every scene.
 * Kept apart from deriving so that a caller can keep what was probed before
 * the generator gets to refuse it.
 */
export function probeBuild(binary: string, platform: Platform): Promise<SheetProbe> {
  return probeSheets(binary, platform, Object.values(SCENES));
}
