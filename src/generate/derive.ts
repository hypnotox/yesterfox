// What the restore for a target consists of: its parts, in the order of
// their priority, derived from a probe of the reference build, which gives
// Proton, and one of the target, on which the restore is to bring it back.

import type { SvgFile } from "../capture/icons.ts";
import type { BuildPin, Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import type { ChromePartId } from "../restore/choices.ts";
import { assembleHead, type PartFile, partBody, type RestoreSheets } from "../restore/restore.ts";
import { type Builds, readBuilds, type Standing } from "./align.ts";
import { AREAS, type AreaId, areaRules, areaScope, type Located, subjectKey } from "./areas.ts";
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
import {
  derivePropertyRestore,
  type PropertyProbe,
  type PropertyRestore,
  type PropertyScope,
} from "./properties.ts";
import { probeSheets, type SheetProbe, type Tree } from "./sheets.ts";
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
  /**
   * Of the subjects of the target's own declarations (`unmarkedSubjects`),
   * by `subjectKey`, those that the reference build's window has with Proton
   * showing (`findInProton`), whose declarations are undone.
   */
  readonly protonHas: readonly string[];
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
    Record<"novaBlock" | "movedOut" | "unmarked" | "pseudoBeside", readonly Described[]>
  >;
  /** The target's own declarations, left be unless undoing takes them (the fill). */
  readonly base: readonly Described[];
  /**
   * Of `base`, those whose every selector a user stylesheet cannot name, such
   * as `::part()` or a shadow tree's own rules: the 161 baseline cannot tell
   * whether they are about Proton's elements, nor undo them.
   */
  readonly unreachable: readonly Described[];
  /** Proton's declarations that the target lacks and that are stated again, by why. */
  readonly protonLost: Readonly<Record<"protonOnly161" | "baseDrift", readonly Described[]>>;
  /** Proton's declarations that name an image the target no longer has; not stated again. */
  readonly goneImages: readonly Described[];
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
  const { aliases, builds, longhandsDiffering, properties: probed } = readProbe(probe);
  const tokens = deriveTokenRestore(builds, probed);
  const properties = derivePropertyRestore(builds, probed);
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

/** The builds of a probe, lined up, with what the property part needs to know of them. */
function readProbe(probe: RestoreProbe): {
  aliases: ReadonlyMap<string, string>;
  builds: Builds;
  longhandsDiffering: readonly string[];
  properties: PropertyProbe;
} {
  const { target } = probe;
  if (target.sheets.documentUrl !== probe.documentUrl) {
    throw new Error(
      `The builds were probed in different windows: ${probe.documentUrl} and ${target.sheets.documentUrl}.`,
    );
  }
  const aliases = urlAliases(target.icons.located, target.sheets.texts);
  const builds = readBuilds(
    probe,
    target.sheets,
    aliases,
    new Set(probe.protonHas),
    new Set(target.icons.gone),
  );
  const longhandsDiffering = differingLonghands(probe.longhands, target.sheets.longhands);
  return {
    aliases,
    builds,
    longhandsDiffering,
    properties: {
      elementKinds: target.sheets.elementKinds,
      unprobedHosts: target.sheets.unprobedHosts,
      builtDifferently: BUILT_DIFFERENTLY,
      documentUrl: target.sheets.documentUrl,
      longhands: { ...probe.longhands, ...target.sheets.longhands },
      reservedColors: [...new Set([...probe.reservedColors, ...target.sheets.reservedColors])],
      longhandsDiffering,
    },
  };
}

/**
 * The subjects of the target's declarations that have no twin in Proton and
 * are not marked as Nova's, once each: what to ask the reference build's
 * window about (`findInProton`), so that what the target has of its own on
 * what Proton had is undone. A probe without `protonHas` will do.
 */
export function unmarkedSubjects(probe: Omit<RestoreProbe, "protonHas">): PropertySubject[] {
  const { builds } = readProbe({ ...probe, protonHas: [] });
  const subjects = new Map<string, PropertySubject>();
  for (const each of builds.alignment.base) {
    const { tree } = each.occurrence;
    for (const { base } of each.subjects) subjects.set(subjectKey(tree, base), { tree, base });
  }
  return [...subjects.values()];
}

/** A subject of the property part's rules: a base selector in the tree whose rules name it. */
export interface PropertySubject {
  readonly tree: Tree;
  readonly base: string;
}

/**
 * Every subject the property part of the restore asks whether to keep, once
 * each: what the locate pass finds the areas of, so that `deriveParts` can
 * hold each part to the subjects of its area.
 */
export function propertySubjects(probe: RestoreProbe): PropertySubject[] {
  const { builds, properties } = readProbe(probe);
  const subjects = new Map<string, PropertySubject>();
  derivePropertyRestore(builds, properties, {
    keepSubject: (tree, base) => {
      subjects.set(subjectKey(tree, base), { tree, base });
      return true;
    },
  });
  return [...subjects.values()];
}

/** The restore's `userChrome.css` in parts (docs/decisions/selectable-parts.md). */
export interface DerivedParts {
  /** What every selection starts with: the whole restore's namespaces and layer order, and the areas' roots. */
  readonly head: PartFile;
  /**
   * The body of each part: for the colours the whole restore's token part,
   * and for each area the property part held to it and kept to its subjects.
   */
  readonly bodies: Readonly<Record<ChromePartId, PartFile>>;
  /**
   * For each area, how many subjects its part keeps, and how many of its
   * blocks are written for elements of shadow trees under its container query.
   */
  readonly stats: Readonly<Record<AreaId, { readonly subjects: number; readonly gated: number }>>;
}

/**
 * Derives the restore's `userChrome.css` in parts from what was probed and
 * where the locate pass found the subjects of `propertySubjects`. Every part
 * of an area keeps
 *
 * - the subjects found in the area, in the document or in shadow trees;
 * - the subjects found nowhere, unless they can only match in a part of the
 *   window left to Nova (`dead`), since a state no scene shows may hold them;
 *
 * and writes a shadow tree's rules for elements of shadow trees, under the
 * area's container query, only for subjects found inside a shadow tree in
 * the area and for those found nowhere (the policy P2s of the decision).
 * Throws on a subject that `located` does not know, which is located for
 * another probe.
 */
export function deriveParts(probe: RestoreProbe, located: Located): DerivedParts {
  const { builds, properties: probed } = readProbe(probe);
  const tokens = deriveTokenRestore(builds, probed);
  const whole = derivePropertyRestore(builds, probed);
  const bodies: Partial<Record<ChromePartId, PartFile>> = {
    colours: partBody("colours", tokens.css),
  };
  const stats: Partial<Record<AreaId, { subjects: number; gated: number }>> = {};
  for (const { id } of AREAS) {
    const scope = scopeOf(id, located);
    const kept = new Set<string>();
    const part = derivePropertyRestore(builds, probed, {
      ...scope,
      keepSubject: (tree, base, url) => {
        const keep = scope.keepSubject(tree, base, url);
        if (keep) kept.add(subjectKey(tree, base));
        return keep;
      },
    });
    bodies[id] = partBody(id, part.css);
    stats[id] = {
      subjects: kept.size,
      gated: part.css.split(`@container ${scope.area.gate} {`).length - 1,
    };
  }
  return {
    head: assembleHead([tokens, whole], areaRules()),
    bodies: bodies as Record<ChromePartId, PartFile>,
    stats: stats as Record<AreaId, { subjects: number; gated: number }>,
  };
}

/**
 * What holds the property part to area `id`, by where `located` found each
 * subject. A subject placed in no area, as one found only inside a part of
 * the window left to Nova, is kept in no part; listed as unplaced instead,
 * it would be kept in every part.
 */
function scopeOf(id: AreaId, located: Located): Required<PropertyScope> {
  const placed = (tree: Tree, base: string) => {
    const key = subjectKey(tree, base);
    const at = located.placed.get(key);
    if (at === undefined && !located.unplaced.has(key)) {
      throw new Error(
        `The locate pass was not asked where ${base} (${JSON.stringify(tree)}) is, so it located another probe's subjects.`,
      );
    }
    return { at, dead: located.dead.has(key) };
  };
  return {
    area: areaScope(id),
    keepSubject: (tree, base) => {
      const { at, dead } = placed(tree, base);
      if (at) return at.document.includes(id) || at.shadow.includes(id);
      return !dead;
    },
    gateSubject: (tree, base) => {
      const { at, dead } = placed(tree, base);
      if (at) return at.shadow.includes(id);
      return !dead;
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
      unmarked: list("unmarked"),
      pseudoBeside: list("pseudoBeside"),
    },
    base: list("base"),
    unreachable: builds.alignment.base
      .filter((each) => each.subjects.length === 0)
      .map((each) => describe(each)),
    protonLost: { protonOnly161: list("protonOnly161"), baseDrift: list("baseDrift") },
    goneImages: builds.alignment.gone.map((each) => describe(each)),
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
