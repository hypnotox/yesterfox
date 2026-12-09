// The downloads: one zip per system for a Firefox version, holding the `chrome/`
// folder to put in a Firefox profile with the licence that covers it.

import { createHash } from "node:crypto";
import type { SystemRestore } from "./inputs.ts";
import type { Download } from "./model.ts";
import { SYSTEMS } from "./model.ts";
import { zip } from "./zip.ts";

/** The licence text's name inside the folder; `.txt` so that every system opens it. */
export const LICENCE_FILE = "LICENSE-MPL-2.0.txt";

export interface Packed {
  readonly download: Download;
  readonly archive: Buffer;
}

/** Packs each system's restore for Firefox `version`, named after the release `tag`. */
export function pack(
  version: string,
  restores: readonly SystemRestore[],
  licence: Buffer,
  tag: string,
): readonly Packed[] {
  if (!/^[A-Za-z0-9][\w.-]*$/.test(tag)) throw new Error(`Not a tag to name files after: ${tag}`);
  return restores.map(({ platform, userChrome, userContent }) => {
    const archive = zip([
      { name: "chrome/userChrome.css", data: userChrome },
      { name: "chrome/userContent.css", data: userContent },
      { name: `chrome/${LICENCE_FILE}`, data: licence },
    ]);
    return {
      download: {
        platform,
        file: `yesterfox-${tag}-firefox-${version}-${SYSTEMS[platform].slug}.zip`,
        bytes: archive.length,
        sha256: createHash("sha256").update(archive).digest("hex"),
      },
      archive,
    };
  });
}
