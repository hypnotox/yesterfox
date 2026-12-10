// The downloads: for a Firefox version and system, the zip of the whole
// restore, holding the `chrome/` folder to put in a Firefox profile with the
// licence that covers it, and the zip of every other selection of parts,
// which the download picker assembles in the visitor's browser from the part
// files listed here (`packParts`).

import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import type { Platform } from "../firefox/pins.ts";
import type { SystemRestore } from "./inputs.ts";
import type { Download, PartFile, PartList, PartPieces, SelectionZip } from "./model.ts";
import { SYSTEMS } from "./model.ts";
import { concatBytes, normalise, planZip, selectionKey, storedZip } from "./picker.ts";
import { zip } from "./zip.ts";

/** The licence text's name inside the folder; `.txt` so that every system opens it. */
export const LICENCE_FILE = "LICENSE-MPL-2.0.txt";

/** A file of the site, by its path from the site's root. */
export interface SiteFile {
  readonly path: string;
  readonly data: Buffer;
}

export interface Packed {
  readonly download: Download;
  /** The zip of the whole restore, in `downloads/`. */
  readonly archive: Buffer;
  /** The files the picker fetches for this download's other selections, named by content. */
  readonly parts: readonly SiteFile[];
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const TAG = /^[A-Za-z0-9][\w.-]*$/;

/**
 * The files of the site that the picker fetches, each named by its content,
 * so that a file several zips share is listed once.
 */
function byContent() {
  const files: SiteFile[] = [];
  const add = (data: Buffer, extension: string): PartFile & { data: Buffer } => {
    const hash = sha256(data);
    const path = `parts/${hash}.${extension}`;
    if (!files.some((each) => each.path === path)) files.push({ path, data });
    return { href: path, sha256: hash, bytes: data.length, data };
  };
  return { files, add };
}

/**
 * Packs each system's restore for Firefox `version`, named after the release
 * `tag`: the zip of the whole restore, with every part of `parts`, and what
 * the picker needs for every other selection (`packParts`).
 */
export function pack(
  version: string,
  parts: PartList,
  restores: readonly SystemRestore[],
  licence: Buffer,
  tag: string,
): readonly Packed[] {
  const packed = packParts(version, parts, restores, licence, tag);
  return restores.map((restore, index) => {
    const selections = packed[index] as PackedParts;
    const content = restore.parts[parts.content];
    if (!content) throw new Error(`No file for the part ${parts.content}`);
    const archive = zip([
      { name: "chrome/userChrome.css", data: restore.userChrome },
      { name: "chrome/userContent.css", data: content },
      { name: `chrome/${LICENCE_FILE}`, data: licence },
    ]);
    return {
      download: {
        platform: restore.platform,
        file: `${fileStem(tag, version, restore.platform)}.zip`,
        bytes: archive.length,
        sha256: sha256(archive),
        pieces: selections.pieces,
        zips: selections.zips,
        coloursShare: restore.coloursShare,
      },
      archive,
      parts: selections.files,
    };
  });
}

/** What every zip of a release, version and system is named after. */
function fileStem(tag: string, version: string, platform: Platform): string {
  if (!TAG.test(tag)) throw new Error(`Not a tag to name files after: ${tag}`);
  return `yesterfox-${tag}-firefox-${version}-${SYSTEMS[platform].slug}`;
}

/** A system's restore as the files of its parts, which `packParts` packs. */
export interface PartSheets {
  readonly platform: Platform;
  /** Starts every `userChrome.css` joined from parts. */
  readonly head: Buffer;
  /** By part id: the base's and each area's body of `userChrome.css`, and the content part's `userContent.css`. */
  readonly parts: Readonly<Record<string, Buffer>>;
  /** The whole restore's `userChrome.css`. */
  readonly userChrome: Buffer;
  /** The sheets without rules. */
  readonly emptyUserChrome: Buffer;
  readonly emptyUserContent: Buffer;
}

export interface PackedParts {
  readonly platform: Platform;
  /** What the picker joins the zips from. */
  readonly pieces: PartPieces;
  /** The zip of every selection but the whole restore, which `pack` packs, in `selections`' order. */
  readonly zips: readonly SelectionZip[];
  /** The files the picker fetches, named by content. */
  readonly files: readonly SiteFile[];
}

/**
 * Every selection a visitor can make, as normalised ids, each once: of the
 * ways to tick the boxes, those that tick something.
 */
export function selections(parts: PartList): readonly (readonly string[])[] {
  const order = [parts.base, ...parts.areas, parts.content];
  const found = new Map<string, readonly string[]>();
  for (let mask = 1; mask < 2 ** order.length; mask++) {
    const ids = normalise(
      parts,
      order.filter((_, bit) => mask & (1 << bit)),
    );
    found.set(selectionKey(parts, ids), ids);
  }
  return [...found.values()];
}

/**
 * For each system's restore for Firefox `version`, named after the release
 * `tag`: the part files the picker fetches, and the zip of every selection
 * but the whole restore as the picker will assemble it, computed with the
 * picker's own functions (`planZip`, `concatBytes`, `storedZip`), with
 * Node's CRC-32, which `tests/site/picker.test.ts` shows equals the picker's.
 * A system without a file for each part of the list, or with a file for a
 * part it does not name, is refused.
 */
export function packParts(
  version: string,
  parts: PartList,
  restores: readonly PartSheets[],
  licence: Buffer,
  tag: string,
): readonly PackedParts[] {
  const everything = selectionKey(parts, [parts.base, ...parts.areas, parts.content]);
  return restores.map((restore) => {
    normalise(parts, Object.keys(restore.parts));
    const named = fileStem(tag, version, restore.platform);
    const { files, add } = byContent();
    const file = (data: Buffer, extension: string): PartFile => {
      const { href, sha256, bytes } = add(data, extension);
      return { href, sha256, bytes };
    };
    const pieces: PartPieces = {
      head: file(restore.head, "css"),
      parts: Object.fromEntries(
        Object.entries(restore.parts).map(([id, data]) => [id, file(data, "css")]),
      ),
      userChrome: file(restore.userChrome, "css"),
      emptyUserChrome: file(restore.emptyUserChrome, "css"),
      emptyUserContent: file(restore.emptyUserContent, "css"),
      licence: { name: `chrome/${LICENCE_FILE}`, ...file(licence, "txt") },
    };
    const stored = new Map(files.map(({ path, data }) => [path, data]));
    const dataOf = ({ href }: PartFile) => {
      const data = stored.get(href);
      if (!data) throw new Error(`No file at ${href}`);
      return data;
    };
    const zips = selections(parts)
      .map((ids) => ({ ids, key: selectionKey(parts, ids) }))
      .filter(({ key }) => key !== everything)
      .map(({ ids, key }): SelectionZip => {
        const entries = planZip(parts, ids, pieces);
        if (!entries) throw new Error(`Nothing to pack for ${key}`);
        const archive = storedZip(
          entries.map(({ name, pieces }) => ({ name, data: concatBytes(pieces.map(dataOf)) })),
          crc32,
        );
        return { key, file: `${named}-${key}.zip`, sha256: sha256(archive), bytes: archive.length };
      });
    return { platform: restore.platform, pieces, zips, files };
  });
}
