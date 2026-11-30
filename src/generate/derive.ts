// What the restore consists of: its parts, in the order of their priority,
// derived from one probe of the reference build.

import type { Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import type { RestoreSheets } from "../restore/restore.ts";
import { ICON_PART } from "./icons.ts";
import { derivePropertyRestore, type PropertyRestore } from "./properties.ts";
import { probeSheets, type SheetProbe, sheetOccurrences } from "./sheets.ts";
import { BUILT_DIFFERENTLY } from "./structure.ts";
import { deriveTokenRestore, type TokenRestore } from "./tokens.ts";

export interface DerivedRestore {
  /** The parts of each stylesheet. */
  readonly sheets: RestoreSheets;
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
    sheets: { chrome: [tokens, properties], content: [ICON_PART] },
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
