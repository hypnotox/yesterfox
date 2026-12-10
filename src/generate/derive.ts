// What the restore for a target consists of: its parts, in the order of
// their priority, derived from a probe of the reference build, which gives
// Proton, and one of the target, on which the restore is to bring it back.

import type { SvgFile } from "../capture/icons.ts";
import type { BuildPin, Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import type { RestoreSheets } from "../restore/restore.ts";
import { type Builds, readBuilds, type Standing } from "./align.ts";
import { type Described, describe } from "./declarations.ts";
import {
  deriveIconRestore,
  type IconRestore,
  locateIcons,
  type ProbedIcon,
  probeIcons,
  type TargetIcons,
  urlAliases,
  withTargetUrls,
} from "./icons.ts";
import { derivePropertyRestore, type PropertyRestore } from "./properties.ts";
import { probeSheets, type SheetProbe } from "./sheets.ts";
import { BUILT_DIFFERENTLY } from "./structure.ts";
import { deriveTokenRestore, type TokenRestore } from "./tokens.ts";

/** What the reference build was asked, for Proton. */
export interface ReferenceProbe extends SheetProbe {
  readonly version: string;
  /** The SVG files that differ between the designs. */
  readonly icons: readonly ProbedIcon[];
  /** Every SVG file of the build, to tell a later build's files by. */
  readonly iconFiles: readonly SvgFile[];
}

/** What the target was asked: its stylesheets, and where it has the reference build's icons. */
export interface TargetProbe {
  readonly sheets: SheetProbe;
  readonly icons: TargetIcons;
}

/** Everything the restore for a target is derived from. */
export interface RestoreProbe extends ReferenceProbe {
  readonly target: TargetProbe;
}

/** How the target's declarations line up with Proton's, for a reader of `derivation.json`. */
export interface AlignmentReport {
  readonly versions: { readonly reference: string; readonly target: string };
  /** How many declarations have each standing, of tokens and of standard properties. */
  readonly counts: {
    readonly tokens: Readonly<Partial<Record<Standing, number>>>;
    readonly properties: Readonly<Partial<Record<Standing, number>>>;
  };
  /** The target's declarations that are undone, by why. */
  readonly undone: Readonly<
    Record<"novaBlock" | "movedOut" | "pseudoBeside", readonly Described[]>
  >;
  /** The target's own declarations, left be unless undoing takes them (the fill). */
  readonly base: readonly Described[];
  /** Proton's declarations that the target lacks and that are stated again, by why. */
  readonly protonLost: Readonly<Record<"protonOnly161" | "baseDrift", readonly Described[]>>;
  /** URLs of the reference build's icons, to the URLs by which the target has them. */
  readonly urlAliases: Readonly<Record<string, string>>;
  /** Kinds of element that only one build's window held. */
  readonly kinds: {
    readonly onlyInReference: readonly string[];
    readonly onlyInTarget: readonly string[];
  };
  /** Properties that the builds expand into different longhands. */
  readonly longhandsDiffering: readonly string[];
}

export interface DerivedRestore {
  /** The parts of each stylesheet. */
  readonly sheets: RestoreSheets;
  /** Every token the restore bears on, for a check to record. */
  readonly tokens: readonly string[];
  /** What each part did and could not do, and how the builds line up. */
  readonly report: {
    readonly tokens: TokenRestore["report"];
    readonly properties: PropertyRestore["report"];
    readonly icons: IconRestore["report"];
    readonly alignment: AlignmentReport;
  };
}

/**
 * Derives every part of the restore for the target from what was probed:
 * what the target applies of Nova's is undone, and Proton's declarations of
 * the reference build are stated again over it. The restore reaches what
 * the target's window held, and its icon rules name both builds' URLs.
 * Throws on what it does not model, and if the two probes are not of the
 * same window.
 */
export function deriveRestore(probe: RestoreProbe): DerivedRestore {
  const { target } = probe;
  if (target.sheets.documentUrl !== probe.documentUrl) {
    throw new Error(
      `The builds were probed in different windows: ${probe.documentUrl} and ${target.sheets.documentUrl}.`,
    );
  }
  const aliases = urlAliases(target.icons.located, target.sheets.texts);
  const builds = readBuilds(probe, target.sheets, aliases);
  const longhandsDiffering = differingLonghands(probe.longhands, target.sheets.longhands);
  const reach = {
    elementKinds: target.sheets.elementKinds,
    unprobedHosts: target.sheets.unprobedHosts,
    builtDifferently: BUILT_DIFFERENTLY,
  };
  const tokens = deriveTokenRestore(builds, reach);
  const properties = derivePropertyRestore(builds, {
    ...reach,
    documentUrl: target.sheets.documentUrl,
    longhands: { ...probe.longhands, ...target.sheets.longhands },
    reservedColors: [...new Set([...probe.reservedColors, ...target.sheets.reservedColors])],
    longhandsDiffering,
  });
  const redrawn = deriveIconRestore(withTargetUrls(probe.icons, target.icons));
  return {
    sheets: { chrome: [tokens, properties], content: [redrawn.part] },
    tokens: tokens.tokens,
    report: {
      tokens: tokens.report,
      properties: properties.report,
      icons: redrawn.report,
      alignment: reportAlignment(probe, builds, aliases, longhandsDiffering),
    },
  };
}

/** The properties that both builds know and expand into different longhands. */
function differingLonghands(
  reference: SheetProbe["longhands"],
  target: SheetProbe["longhands"],
): string[] {
  return Object.keys(reference)
    .filter((prop) => prop in target)
    .filter((prop) => JSON.stringify(reference[prop]) !== JSON.stringify(target[prop]))
    .sort();
}

function reportAlignment(
  probe: RestoreProbe,
  builds: Builds,
  aliases: ReadonlyMap<string, string>,
  longhandsDiffering: readonly string[],
): AlignmentReport {
  const { standing } = builds.alignment;
  const counts = {
    tokens: {} as Partial<Record<Standing, number>>,
    properties: {} as Partial<Record<Standing, number>>,
  };
  const listed = new Map<Standing, Described[]>();
  for (const [each, found] of standing) {
    const of = each.prop.startsWith("--") ? counts.tokens : counts.properties;
    of[found] = (of[found] ?? 0) + 1;
    listed.set(found, [...(listed.get(found) ?? []), describe(each)]);
  }
  const list = (found: Standing) => listed.get(found) ?? [];
  const referenceKinds = new Set(probe.elementKinds);
  const targetKinds = new Set(probe.target.sheets.elementKinds);
  return {
    versions: { reference: probe.version, target: probe.target.icons.version },
    counts,
    undone: {
      novaBlock: list("novaBlock"),
      movedOut: list("movedOut"),
      pseudoBeside: list("pseudoBeside"),
    },
    base: list("base"),
    protonLost: { protonOnly161: list("protonOnly161"), baseDrift: list("baseDrift") },
    urlAliases: Object.fromEntries(aliases),
    kinds: {
      onlyInReference: [...referenceKinds].filter((kind) => !targetKinds.has(kind)).sort(),
      onlyInTarget: [...targetKinds].filter((kind) => !referenceKinds.has(kind)).sort(),
    },
    longhandsDiffering,
  };
}

/**
 * Asks the reference build which stylesheets its window loads, in every
 * scene, which of its SVG files differ between the designs, and where every
 * SVG file is, to find them in a later build. Every browser asked must be
 * `pin`'s version and show Proton, or this throws.
 * Kept apart from deriving so that a caller can keep what was probed before
 * the generator gets to refuse it.
 */
export async function probeBuild(
  binary: string,
  platform: Platform,
  pin: BuildPin,
): Promise<ReferenceProbe> {
  const sheets = await probeSheets(binary, platform, pin, Object.values(SCENES));
  const icons = await probeIcons(binary, platform, pin);
  return { ...sheets, version: pin.version, icons: icons.sources, iconFiles: icons.files };
}

/**
 * Asks the target which stylesheets its window loads with Nova, in every
 * scene, and where it has the reference build's icons. Every browser asked
 * must be `pin`'s version with Nova on, which a target cannot turn off, or
 * this throws.
 */
export async function probeTarget(
  binary: string,
  platform: Platform,
  pin: BuildPin,
  reference: ReferenceProbe,
): Promise<TargetProbe> {
  const sheets = await probeSheets(binary, platform, pin, Object.values(SCENES), true);
  const icons = await locateIcons(binary, platform, pin, {
    sources: reference.icons,
    files: reference.iconFiles,
  });
  return { sheets, icons };
}
