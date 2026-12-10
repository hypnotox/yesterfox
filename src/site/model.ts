// What the site shows: one release, from one commit, with a download per
// Firefox version and system and what the restore cannot bring back.

import type { Platform } from "../firefox/pins.ts";

/** Each system as users know it, in the order the site lists them. */
export const SYSTEMS: Readonly<
  Record<Platform, { readonly slug: string; readonly label: string }>
> = {
  linux: { slug: "linux", label: "Linux" },
  win32: { slug: "windows", label: "Windows" },
  darwin: { slug: "macos", label: "macOS" },
};
export const PLATFORMS = Object.keys(SYSTEMS) as readonly Platform[];

/** A run of text in a list item, as written in Markdown. */
export interface Inline {
  readonly text: string;
  readonly strong: boolean;
  readonly code: boolean;
}
export type Item = readonly Inline[];

/** One sentence for users about what stays Nova's, on the systems where it does. */
export interface Limitation {
  readonly what: string;
  readonly systems: readonly Platform[];
}

/** A file of the site that the picker fetches, named by its content. */
export interface PartFile {
  /** Its path from the site's root, `parts/<sha256>.<extension>`. */
  readonly href: string;
  readonly sha256: string;
  readonly bytes: number;
}

/** A file of an assembled zip: where the picker fetches it, and its name in the zip. */
export interface ZipPart extends PartFile {
  readonly name: string;
}

/** A zip that the picker assembles in the visitor's browser from checked files only. */
export interface Assembled {
  readonly file: string;
  /** Of the zip, which the picker refuses to offer if it differs. */
  readonly sha256: string;
  readonly bytes: number;
  /** In the order of the zip. */
  readonly entries: readonly ZipPart[];
}

/**
 * The parts a visitor can tick, in the order of a selection's key: the base,
 * the areas, and the part that is `userContent.css`.
 */
export interface PartList {
  /** Joined after the head into every `userChrome.css` with an area, so ticking any area ticks it. */
  readonly base: string;
  /** Each a body of `userChrome.css`, joined after the base in this order. */
  readonly areas: readonly string[];
  /** All of `userContent.css`. */
  readonly content: string;
}

/** The checked files that the picker joins into the zips of one system. */
export interface PartPieces {
  /** Starts every `userChrome.css` joined from parts. */
  readonly head: PartFile;
  /** By part id: the base's and each area's body of `userChrome.css`, and the content part's `userContent.css`. */
  readonly parts: Readonly<Record<string, PartFile>>;
  /** The whole restore's `userChrome.css`, which a zip with every area holds. */
  readonly userChrome: PartFile;
  /** The sheets without rules, for a stylesheet that no ticked part is in. */
  readonly emptyUserChrome: PartFile;
  readonly emptyUserContent: PartFile;
  /** The licence, with its name in the zip. */
  readonly licence: ZipPart;
}

/** One file of a planned zip: its name, and the files whose bytes it is, one after another. */
export interface PlannedEntry {
  readonly name: string;
  readonly pieces: readonly PartFile[];
}

/** The zip of a selection, as the site generator computed it for the picker to assemble. */
export interface SelectionZip {
  /** The selection's key: its ticked ids, after normalising, joined with `+`. */
  readonly key: string;
  readonly file: string;
  /** Of the zip, which the picker refuses to offer if it differs. */
  readonly sha256: string;
  readonly bytes: number;
}

export interface Download {
  readonly platform: Platform;
  /** The zip's file name, in `downloads/`: the whole restore, which needs no script. */
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  /** The zips with one part, which the picker assembles. */
  readonly look: Assembled;
  readonly icons: Assembled;
}

/** A Firefox version that the release offers a restore for. */
export interface FirefoxVersion {
  readonly version: string;
  readonly buildId: string;
  /** One per system, in the order of `PLATFORMS`. */
  readonly downloads: readonly Download[];
  /** What the checks accept on this version. */
  readonly limitations: readonly Limitation[];
}

export interface Site {
  /** The release tag, or `preview` for a build of a branch. */
  readonly tag: string;
  /** The full hash of the commit everything was built from, if known. */
  readonly commit?: string;
  readonly versions: readonly FirefoxVersion[];
  /** What the restore cannot bring back on any version. */
  readonly cannotBringBack: readonly Item[];
}
