// What the restore consists of: its parts, in the order of their priority,
// derived from one probe of the reference build.

import type { BuildPin, Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import type { RestoreSheets } from "../restore/restore.ts";
import { deriveIconRestore, type IconRestore, type IconSource, probeIcons } from "./icons.ts";
import { derivePropertyRestore, type PropertyRestore } from "./properties.ts";
import { probeSheets, type SheetProbe, sheetOccurrences } from "./sheets.ts";
import { BUILT_DIFFERENTLY } from "./structure.ts";
import { deriveTokenRestore, type TokenRestore } from "./tokens.ts";

/** What the restore is derived from: what the reference build was asked. */
export interface BuildProbe extends SheetProbe {
  /** The SVG files that differ between the designs. */
  readonly icons: readonly IconSource[];
}

export interface DerivedRestore {
  /** The parts of each stylesheet. */
  readonly sheets: RestoreSheets;
  /** Every token the restore bears on, for a check to record. */
  readonly tokens: readonly string[];
  /** What each part did and could not do. */
  readonly report: {
    readonly tokens: TokenRestore["report"];
    readonly properties: PropertyRestore["report"];
    readonly icons: IconRestore["report"];
  };
}

/** Derives every part of the restore from what was probed. */
export function deriveRestore(probe: BuildProbe): DerivedRestore {
  const occurrences = sheetOccurrences(probe);
  const reach = { ...probe, builtDifferently: BUILT_DIFFERENTLY };
  const tokens = deriveTokenRestore(occurrences, reach);
  const properties = derivePropertyRestore(occurrences, reach);
  const icons = deriveIconRestore(probe.icons);
  return {
    sheets: { chrome: [tokens, properties], content: [icons.part] },
    tokens: tokens.tokens,
    report: { tokens: tokens.report, properties: properties.report, icons: icons.report },
  };
}

/**
 * Asks the given build which stylesheets its window loads, in every scene,
 * and which of its SVG files differ between the designs. Every browser asked
 * must be `pin`'s version and show Proton, or this throws: the restore is
 * derived from the reference build only.
 * Kept apart from deriving so that a caller can keep what was probed before
 * the generator gets to refuse it.
 */
export async function probeBuild(
  binary: string,
  platform: Platform,
  pin: BuildPin,
): Promise<BuildProbe> {
  const sheets = await probeSheets(binary, platform, pin, Object.values(SCENES));
  return { ...sheets, icons: await probeIcons(binary, platform, pin) };
}
