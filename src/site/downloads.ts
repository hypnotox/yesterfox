// The downloads: for a Firefox version and system, the zip of the whole
// restore, holding the `chrome/` folder to put in a Firefox profile with the
// licence that covers it, and the zips of one part each, which the download
// picker assembles in the visitor's browser from the part files listed here.

import { createHash } from "node:crypto";
import type { SystemRestore } from "./inputs.ts";
import type { Assembled, Download, PartFile } from "./model.ts";
import { SYSTEMS } from "./model.ts";
import { storedZip } from "./picker.ts";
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
  /** The files the picker fetches for this download's zips of one part, named by content. */
  readonly parts: readonly SiteFile[];
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Packs each system's restore for Firefox `version`, named after the release `tag`. */
export function pack(
  version: string,
  restores: readonly SystemRestore[],
  licence: Buffer,
  tag: string,
): readonly Packed[] {
  if (!/^[A-Za-z0-9][\w.-]*$/.test(tag)) throw new Error(`Not a tag to name files after: ${tag}`);
  return restores.map(
    ({ platform, userChrome, userContent, emptyUserChrome, emptyUserContent }) => {
      const named = `yesterfox-${tag}-firefox-${version}-${SYSTEMS[platform].slug}`;
      const archive = zip([
        { name: "chrome/userChrome.css", data: userChrome },
        { name: "chrome/userContent.css", data: userContent },
        { name: `chrome/${LICENCE_FILE}`, data: licence },
      ]);
      const parts: SiteFile[] = [];
      const part = (data: Buffer, extension: string): PartFile & { data: Buffer } => {
        const hash = sha256(data);
        const path = `parts/${hash}.${extension}`;
        if (!parts.some((each) => each.path === path)) parts.push({ path, data });
        return { href: path, sha256: hash, bytes: data.length, data };
      };
      // Both stylesheets are in every zip, the one of a part not chosen
      // without rules, so that unpacking it replaces an older one.
      const assembled = (file: string, chrome: Buffer, content: Buffer): Assembled => {
        const entries = [
          { name: "chrome/userChrome.css", ...part(chrome, "css") },
          { name: "chrome/userContent.css", ...part(content, "css") },
          { name: `chrome/${LICENCE_FILE}`, ...part(licence, "txt") },
        ];
        const stored = storedZip(entries);
        return {
          file,
          sha256: sha256(stored),
          bytes: stored.length,
          entries: entries.map(({ name, href, sha256, bytes }) => ({ name, href, sha256, bytes })),
        };
      };
      return {
        download: {
          platform,
          file: `${named}.zip`,
          bytes: archive.length,
          sha256: sha256(archive),
          look: assembled(`${named}-look.zip`, userChrome, emptyUserContent),
          icons: assembled(`${named}-icons.zip`, emptyUserChrome, userContent),
        },
        archive,
        parts,
      };
    },
  );
}
