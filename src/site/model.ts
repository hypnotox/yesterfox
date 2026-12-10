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
