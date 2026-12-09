// The check's own table of the icon URLs that a target moved, derived from
// the bytes of both builds' SVG files and not from the generator, to hold
// the generator's table to (`urlAliases` in `derivation.json`), and the part
// of either that the comparison of captures may read a moved URL by.

import type { SvgFile, UrlLoad } from "../capture/icons.ts";
import type { MovedUrl } from "../compare/across.ts";
import { isDrawn } from "./icons.ts";

export interface AliasesByBytes {
  /**
   * Each of the reference build's files that asks for the Nova pref, that the
   * target does not have at its place, and that one file of the target has
   * byte for byte under another URL: by that file's URL as its archive gives it.
   */
  readonly aliases: readonly MovedUrl[];
  /** Such files that several files of the target have byte for byte, with their URLs. */
  readonly ambiguous: readonly {
    readonly reference: string;
    readonly targets: readonly string[];
  }[];
  /** Files that do not ask for the pref and moved byte for byte; no table holds them. */
  readonly movedWithoutPref: readonly MovedUrl[];
}

/** Derives which icon files the target moved, from the bytes of both builds' files. */
export function aliasesByBytes(
  reference: readonly SvgFile[],
  target: readonly SvgFile[],
): AliasesByBytes {
  const placeOf = (file: SvgFile) => file.archive + file.path;
  const places = new Set(target.map(placeOf));
  const withBytes = Map.groupBy(target, (file) => file.sha256);
  const aliases: MovedUrl[] = [];
  const ambiguous: { reference: string; targets: string[] }[] = [];
  const movedWithoutPref: MovedUrl[] = [];
  for (const file of reference) {
    if (places.has(placeOf(file))) continue;
    const alike = withBytes.get(file.sha256) ?? [];
    const [only] = alike;
    // A file whose URL still leads to its bytes has moved only in the archive.
    if (!only || alike.some((there) => there.url === file.url)) continue;
    if (alike.length > 1) {
      if (file.asksNova) ambiguous.push({ reference: file.url, targets: alike.map((x) => x.url) });
      continue;
    }
    (file.asksNova ? aliases : movedWithoutPref).push({ reference: file.url, target: only.url });
  }
  return { aliases, ambiguous, movedWithoutPref };
}

/**
 * Holds the generator's table of moved icon URLs to the check's own: both
 * must hold the same reference URLs, each once, and give each a target URL
 * that leads to the same file. `places` says where each target URL of both
 * tables leads in the target's archives (`placesOf`), since a target names
 * some files by more than one URL. Returns what is wrong, nothing if the
 * tables agree.
 */
export function checkAliases(
  generator: readonly MovedUrl[],
  derived: AliasesByBytes,
  places: ReadonlyMap<string, string | null>,
): string[] {
  const problems: string[] = [];
  const references = generator.map((alias) => alias.reference);
  const twice = references.filter((url, index) => references.indexOf(url) !== index);
  if (twice.length > 0) {
    problems.push(`The generator's URL aliases give a URL more than once: ${twice.join(", ")}.`);
  }
  for (const { reference, targets } of derived.ambiguous) {
    problems.push(
      `${reference} is in the target byte for byte more than once, so no alias can be told: ${targets.join(", ")}.`,
    );
  }
  const ours = new Map(derived.aliases.map((alias) => [alias.reference, alias.target]));
  const theirs = new Map(generator.map((alias) => [alias.reference, alias.target]));
  for (const [reference, target] of theirs) {
    const own = ours.get(reference);
    if (own === undefined) {
      problems.push(
        `The generator aliases ${reference} to ${target}, but the target does not have that file moved byte for byte.`,
      );
      continue;
    }
    const [where, ownWhere] = [places.get(target), places.get(own)];
    if (!where || !ownWhere) {
      problems.push(`Where ${!where ? target : own} leads in the target is not known.`);
    } else if (where !== ownWhere) {
      problems.push(
        `The generator aliases ${reference} to ${target}, which leads to ${where}, but the file with its bytes is ${own} at ${ownWhere}.`,
      );
    }
  }
  for (const [reference, own] of ours) {
    if (!theirs.has(reference)) {
      problems.push(
        `The target has ${reference} moved byte for byte to ${own}, but the generator has no alias for it.`,
      );
    }
  }
  return problems;
}

/**
 * The aliases whose target URL is known to load and draw something in the
 * target: the only ones the comparison of captures may read a moved URL by
 * (`compareAcrossBuilds`), so that a broken URL never passes as moved.
 */
export function aliasesThatLoad(
  aliases: readonly MovedUrl[],
  loads: readonly UrlLoad[],
): MovedUrl[] {
  const drawn = new Set(loads.filter(isDrawn).map((load) => load.url));
  return aliases.filter((alias) => drawn.has(alias.target));
}
