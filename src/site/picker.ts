// The download picker: the site's one script, and the zip layout that the
// site generator shares with it. With both parts of the restore ticked the
// visitor gets the prebuilt zip; with one, the picker fetches files that the
// pipeline checked, checks their SHA-256, and stores them in a zip whose
// SHA-256 the site generator computed with these same functions. Nothing is
// generated in the browser (docs/decisions/selectable-parts.md).
//
// For any list of parts (`PartList`), `planZip` says which checked files a
// selection's zip joins into each of its stylesheets, and `assembleSelection`
// puts it together the same way; `start` does not offer such selections yet.
//
// `pickerScript` ships the functions below as `picker.js`, from their source
// text, as the scripts sent to Firefox are. So each must stand on its own: it
// may use only the browser's globals, its parameters, and the other
// functions shipped beside it, and no import or constant of this module.
// Their types are erased.

import type { Assembled, PartList, PartPieces, PlannedEntry, SelectionZip } from "./model.ts";

/** One entry of a zip, as `zipContainer` lays it out. */
export interface ZipRecord {
  /** A relative path with `/` between folders. */
  readonly name: string;
  /** The bytes as stored: compressed for method 8, as they are for method 0. */
  readonly payload: Uint8Array;
  /** The length of the bytes before compression, and their CRC-32. */
  readonly size: number;
  readonly crc: number;
  /** 0 for stored, 8 for deflated. */
  readonly method: number;
}

/**
 * Lays out the entries, in order, as one zip archive: a fixed timestamp, so
 * that the same entries always give the same bytes, and Unix permissions, so
 * that unpacked files are readable.
 */
export function zipContainer(records: readonly ZipRecord[]): Uint8Array {
  const VERSION = 20;
  // Made by Unix, so that unpackers take the permissions from the external attributes.
  const MADE_BY = (3 << 8) | VERSION;
  const REGULAR_FILE_644 = (0o100644 << 16) >>> 0;
  // 1980-01-01 00:00, the earliest time the format can state.
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;
  const MAX_32 = 0xffffffff;
  const encoder = new TextEncoder();
  const named = records.map((record) => {
    if (!/^[\w.-]+(\/[\w.-]+)*$/.test(record.name) || record.name.split("/").includes("..")) {
      throw new Error(`Not a relative file name for a zip entry: ${record.name}`);
    }
    return { ...record, nameBytes: encoder.encode(record.name) };
  });
  const locals = named.reduce(
    (sum, each) => sum + 30 + each.nameBytes.length + each.payload.length,
    0,
  );
  const centrals = named.reduce((sum, each) => sum + 46 + each.nameBytes.length, 0);
  if (locals > MAX_32 || named.some((each) => each.size > MAX_32)) {
    throw new Error("Too large for a zip.");
  }
  const archive = new Uint8Array(locals + centrals + 22);
  const view = new DataView(archive.buffer);
  const offsets: number[] = [];
  let at = 0;
  for (const { nameBytes, payload, size, crc, method } of named) {
    offsets.push(at);
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, VERSION, true);
    view.setUint16(at + 8, method, true);
    view.setUint16(at + 10, DOS_TIME, true);
    view.setUint16(at + 12, DOS_DATE, true);
    view.setUint32(at + 14, crc, true);
    view.setUint32(at + 18, payload.length, true);
    view.setUint32(at + 22, size, true);
    view.setUint16(at + 26, nameBytes.length, true);
    archive.set(nameBytes, at + 30);
    archive.set(payload, at + 30 + nameBytes.length);
    at += 30 + nameBytes.length + payload.length;
  }
  for (const [index, { nameBytes, payload, size, crc, method }] of named.entries()) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, MADE_BY, true);
    view.setUint16(at + 6, VERSION, true);
    view.setUint16(at + 10, method, true);
    view.setUint16(at + 12, DOS_TIME, true);
    view.setUint16(at + 14, DOS_DATE, true);
    view.setUint32(at + 16, crc, true);
    view.setUint32(at + 20, payload.length, true);
    view.setUint32(at + 24, size, true);
    view.setUint16(at + 28, nameBytes.length, true);
    view.setUint32(at + 38, REGULAR_FILE_644, true);
    view.setUint32(at + 42, offsets[index] ?? 0, true);
    archive.set(nameBytes, at + 46);
    at += 46 + nameBytes.length;
  }
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, named.length, true);
  view.setUint16(at + 10, named.length, true);
  view.setUint32(at + 12, centrals, true);
  view.setUint32(at + 16, locals, true);
  return archive;
}

/** The CRC-32 of the bytes, as zip archives state it. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * A zip of the files as they are, uncompressed. The site generator may pass
 * Node's CRC-32, which gives the same numbers as `crc32`, faster.
 */
export function storedZip(
  files: readonly { name: string; data: Uint8Array }[],
  crc: (bytes: Uint8Array) => number = crc32,
): Uint8Array {
  return zipContainer(
    files.map(({ name, data }) => ({
      name,
      payload: data,
      size: data.length,
      crc: crc(data),
      method: 0,
    })),
  );
}

/** The SHA-256 of the bytes, in hex. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The bytes of each chunk, one after another. */
export function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.length;
  }
  return joined;
}

/**
 * Fetches the files of each planned entry, joins them into the entry, and
 * stores the entries in a zip. Fails naming the file if one cannot be loaded
 * or is not what the pipeline checked, or if the zip is not the one the site
 * generator built.
 */
export async function assembleSelection(
  entries: readonly PlannedEntry[],
  wanted: { readonly file: string; readonly sha256: string },
  fetchBytes: (href: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const files: { name: string; data: Uint8Array }[] = [];
  for (const { name, pieces } of entries) {
    const chunks: Uint8Array[] = [];
    for (const piece of pieces) {
      const data = await fetchBytes(piece.href);
      if ((await sha256Hex(data)) !== piece.sha256) {
        throw new Error(`${piece.href} is not the file that was checked`);
      }
      chunks.push(data);
    }
    files.push({ name, data: concatBytes(chunks) });
  }
  const zip = storedZip(files);
  if ((await sha256Hex(zip)) !== wanted.sha256) {
    throw new Error(`the zip put together is not the ${wanted.file} that was built`);
  }
  return zip;
}

/** Puts together a zip of one part, each of whose files is one checked file. */
export function assemble(
  wanted: Assembled,
  fetchBytes: (href: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const entries = wanted.entries.map((entry) => ({ name: entry.name, pieces: [entry] }));
  return assembleSelection(entries, wanted, fetchBytes);
}

/**
 * The ticked ids as a zip is made of them, in the part list's order: any
 * area ticks the base too. Empty when nothing is ticked; an id that is not
 * in the list is refused.
 */
export function normalise(parts: PartList, ticked: Iterable<string>): string[] {
  const order = [parts.base, ...parts.areas, parts.content];
  const chosen = new Set(ticked);
  for (const id of chosen) {
    if (!order.includes(id)) throw new Error(`Not a part: ${id}`);
  }
  if (parts.areas.some((id) => chosen.has(id))) chosen.add(parts.base);
  return order.filter((id) => chosen.has(id));
}

/** The key of the selection: its ids after `normalise`, joined with `+`, or `none`. */
export function selectionKey(parts: PartList, ticked: Iterable<string>): string {
  return normalise(parts, ticked).join("+") || "none";
}

/**
 * What the zip of the selection holds, entry by entry: `userChrome.css` is
 * the whole restore's with every area, the head, the base and the ticked
 * areas' bodies with some, and the sheet without rules with no base;
 * `userContent.css` is the content part's when ticked and the sheet without
 * rules otherwise; then the licence. Nothing for nothing ticked.
 */
export function planZip(
  parts: PartList,
  ticked: Iterable<string>,
  pieces: PartPieces,
): PlannedEntry[] | undefined {
  const ids = normalise(parts, ticked);
  if (ids.length === 0) return undefined;
  const fileOf = (id: string) => {
    const file = pieces.parts[id];
    if (!file) throw new Error(`No file for the part ${id}`);
    return file;
  };
  const areas = parts.areas.filter((id) => ids.includes(id));
  const userChrome = !ids.includes(parts.base)
    ? [pieces.emptyUserChrome]
    : areas.length === parts.areas.length
      ? [pieces.userChrome]
      : [pieces.head, fileOf(parts.base), ...areas.map(fileOf)];
  const userContent = ids.includes(parts.content)
    ? [fileOf(parts.content)]
    : [pieces.emptyUserContent];
  return [
    { name: "chrome/userChrome.css", pieces: userChrome },
    { name: "chrome/userContent.css", pieces: userContent },
    { name: pieces.licence.name, pieces: [pieces.licence] },
  ];
}

/** Which zip the ticked parts ask for; with neither ticked, none is offered. */
export function choiceOf(look: boolean, icons: boolean): "both" | "look" | "icons" | "none" {
  if (look && icons) return "both";
  if (look) return "look";
  if (icons) return "icons";
  return "none";
}

/** What a download link and its row show: the file's name, SHA-256 and size, and where the link points. */
export interface LinkState {
  readonly file: string;
  readonly sha256: string;
  readonly size: string;
  readonly href: string;
  /** Whether the link has the `download` attribute. */
  readonly download: boolean;
  readonly disabled: boolean;
}

/**
 * What a download link shows for the choice. Only with both parts ticked does
 * it point to the zip of the whole restore; otherwise it points nowhere, so
 * that following it without a click, by a middle click, "Save Link As" or
 * dragging it, cannot fetch a zip other than the one the row names.
 */
export function linkState(
  choice: "both" | "look" | "icons" | "none",
  whole: { file: string; sha256: string; size: string; href: string },
  zips: { look: Assembled; icons: Assembled } | undefined,
): LinkState {
  if (choice === "both") return { ...whole, download: true, disabled: false };
  const zip = choice === "none" ? undefined : zips?.[choice];
  if (!zip) return { ...whole, href: "#", download: false, disabled: true };
  return {
    file: zip.file,
    sha256: zip.sha256,
    size: kilobytes(zip.bytes),
    href: "#",
    download: false,
    disabled: false,
  };
}

/**
 * What a download link shows for the ticked parts: the zip of the whole
 * restore with everything ticked, the selection's own zip otherwise, which
 * the picker assembles on a click, and nothing with nothing ticked or for a
 * selection the page has no zip for. As with `linkState`, a link to an
 * assembled zip points nowhere.
 */
export function linkStateFor(
  parts: PartList,
  ticked: Iterable<string>,
  whole: { file: string; sha256: string; size: string; href: string },
  zips: readonly SelectionZip[] | undefined,
): LinkState {
  const key = selectionKey(parts, ticked);
  const everything = selectionKey(parts, [parts.base, ...parts.areas, parts.content]);
  if (key === everything) return { ...whole, download: true, disabled: false };
  const zip = zips?.find((each) => each.key === key);
  if (!zip) return { ...whole, href: "#", download: false, disabled: true };
  return {
    file: zip.file,
    sha256: zip.sha256,
    size: kilobytes(zip.bytes),
    href: "#",
    download: false,
    disabled: false,
  };
}

/** A zip's size as a download row shows it. */
export function kilobytes(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

/** What the page tells the picker: for each version and system, the zips with one part. */
export interface PickerManifest {
  readonly downloads: readonly {
    readonly version: string;
    /** As in the download's `data-system`. */
    readonly system: string;
    readonly look: Assembled;
    readonly icons: Assembled;
  }[];
}

/**
 * Shows the checkboxes of each version and makes its download links follow
 * them. Runs in the browser only; without it the links give the whole
 * restore, as they do with both boxes ticked.
 */
export function start(): void {
  const data = document.getElementById("yesterfox-manifest");
  if (!data) return;
  const manifest = JSON.parse(data.textContent ?? "") as PickerManifest;
  const fetchBytes = async (href: string) => {
    const response = await fetch(href);
    if (!response.ok) throw new Error(`${href} could not be loaded (${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  };
  for (const form of document.querySelectorAll<HTMLFieldSetElement>("fieldset.parts")) {
    const look = form.querySelector<HTMLInputElement>('input[name="look"]');
    const icons = form.querySelector<HTMLInputElement>('input[name="icons"]');
    const status = form.querySelector<HTMLElement>(".status");
    if (!look || !icons || !status) continue;
    const links = [...document.querySelectorAll<HTMLAnchorElement>("a.download")].filter(
      (link) => link.dataset.version === form.dataset.version,
    );
    const rows = links.map((link) => {
      const row = link.closest("tr");
      const hash = row?.querySelector<HTMLElement>(".hash code");
      const size = row?.querySelector<HTMLElement>(".size");
      const entry = manifest.downloads.find(
        (each) => each.version === link.dataset.version && each.system === link.dataset.system,
      );
      const whole = {
        file: link.textContent ?? "",
        sha256: hash?.textContent ?? "",
        size: size?.textContent ?? "",
        href: link.getAttribute("href") ?? "",
      };
      return { link, hash, size, entry, whole };
    });
    const chosen = () => choiceOf(look.checked, icons.checked);
    const show = () => {
      const choice = chosen();
      for (const { link, hash, size, entry, whole } of rows) {
        const state = linkState(choice, whole, entry);
        link.textContent = state.file;
        link.setAttribute("href", state.href);
        link.toggleAttribute("download", state.download);
        link.setAttribute("aria-disabled", String(state.disabled));
        if (hash) hash.textContent = state.sha256;
        if (size) size.textContent = state.size;
      }
      status.textContent =
        choice === "none"
          ? "Tick at least one part: a download without either changes nothing."
          : "";
    };
    for (const { link, entry } of rows) {
      link.addEventListener("click", async (event) => {
        const choice = chosen();
        if (choice === "both") return;
        event.preventDefault();
        const zip = choice === "none" ? undefined : entry?.[choice];
        if (!zip || link.dataset.busy) return;
        link.dataset.busy = "true";
        status.textContent = `Putting ${zip.file} together…`;
        try {
          const bytes = await assemble(zip, fetchBytes);
          const url = URL.createObjectURL(
            new Blob([new Uint8Array(bytes)], { type: "application/zip" }),
          );
          const save = document.createElement("a");
          save.href = url;
          save.download = zip.file;
          document.body.append(save);
          save.click();
          save.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
          status.textContent = `${zip.file} is ready: its SHA-256 is the one shown.`;
        } catch (error) {
          status.textContent = `Nothing was downloaded: ${error instanceof Error ? error.message : String(error)}.`;
        } finally {
          delete link.dataset.busy;
        }
      });
    }
    look.addEventListener("change", show);
    icons.addEventListener("change", show);
    form.hidden = false;
    show();
  }
}

/** Names the licence of the script and its source, for whoever reads `picker.js`. */
const SCRIPT_HEADER = `// Yesterfox's download picker. SPDX-License-Identifier: AGPL-3.0-only
// Source: https://github.com/hypnotox/yesterfox/blob/main/src/site/picker.ts
`;

/** The text of `picker.js`: the functions above, which start once the page has loaded. */
export function pickerScript(): string {
  const functions = [
    zipContainer,
    crc32,
    storedZip,
    sha256Hex,
    concatBytes,
    assembleSelection,
    assemble,
    normalise,
    selectionKey,
    planZip,
    choiceOf,
    linkState,
    linkStateFor,
    kilobytes,
    start,
  ];
  return `${SCRIPT_HEADER}"use strict";\n\n${functions.map(String).join("\n\n")}\n\nstart();\n`;
}
