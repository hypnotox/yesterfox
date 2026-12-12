// The download picker: the site's one script, and the zip layout that the
// site generator shares with it. With every part of the restore ticked the
// visitor gets the prebuilt zip; with fewer, the picker fetches files that
// the pipeline checked, checks their SHA-256, joins them as `planZip` says,
// and stores them in a zip whose SHA-256 the site generator computed with
// these same functions. Nothing is generated in the browser
// (docs/decisions/selectable-parts.md).
//
// `pickerScript` ships the functions below as `picker.js`, from their source
// text, as the scripts sent to Firefox are. So each must stand on its own: it
// may use only the browser's globals, its parameters, and the other
// functions shipped beside it, and no import or constant of this module.
// Their types are erased.

import type { ChromePieces, PartList, PartPieces, PlannedEntry, SelectionZip } from "./model.ts";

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
 * What the selection's `userChrome.css` is joined from, for ids as
 * `normalise` gives them: the whole restore's with every area, the head, the
 * base and the ticked areas' bodies with some, and the sheet without rules
 * with no base. Whatever a piece is, files to fetch or their bytes, so that
 * the site generator judges the very sheets the picker serves.
 */
export function planUserChrome<P>(
  parts: PartList,
  ids: readonly string[],
  pieces: ChromePieces<P>,
): P[] {
  if (!ids.includes(parts.base)) return [pieces.emptyUserChrome];
  const areas = parts.areas.filter((id) => ids.includes(id));
  if (areas.length === parts.areas.length) return [pieces.userChrome];
  return [
    pieces.head,
    ...[parts.base, ...areas].map((id) => {
      const piece = pieces.parts[id];
      if (piece === undefined) throw new Error(`No file for the part ${id}`);
      return piece;
    }),
  ];
}

/**
 * What the zip of the selection holds, entry by entry: `userChrome.css` as
 * `planUserChrome` joins it; `userContent.css` is the content part's when
 * ticked and the sheet without rules otherwise; then the licence. Nothing
 * for nothing ticked.
 */
export function planZip(
  parts: PartList,
  ticked: Iterable<string>,
  pieces: PartPieces,
): PlannedEntry[] | undefined {
  const ids = normalise(parts, ticked);
  if (ids.length === 0) return undefined;
  const userContent = ids.includes(parts.content)
    ? pieces.parts[parts.content]
    : pieces.emptyUserContent;
  if (!userContent) throw new Error(`No file for the part ${parts.content}`);
  return [
    { name: "chrome/userChrome.css", pieces: planUserChrome(parts, ids, pieces) },
    { name: "chrome/userContent.css", pieces: [userContent] },
    { name: pieces.licence.name, pieces: [pieces.licence] },
  ];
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
 * What a download link shows for the ticked parts: the zip of the whole
 * restore with everything ticked, the selection's own zip otherwise, which
 * the picker assembles on a click, and nothing with nothing ticked or for a
 * selection the page has no zip for. A link to an assembled zip points
 * nowhere, so that following it without a click, by a middle click, "Save
 * Link As" or dragging it, cannot fetch a zip other than the one the row
 * names.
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
  if (!zip) return { file: "", sha256: "", size: "", href: "#", download: false, disabled: true };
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

/**
 * What the status line says of the ticked parts: what each zip holds, by the
 * parts' labels, and the sizes of the assembled zips, one per system, or why
 * nothing is offered.
 */
export function describeSelection(
  parts: PartList,
  labels: Readonly<Record<string, string>>,
  ticked: Iterable<string>,
  sizes: readonly number[],
): string {
  const ids = normalise(parts, ticked);
  if (ids.length === 0) return "Tick at least one part: a zip without any would change nothing.";
  const every = [parts.base, ...parts.areas, parts.content];
  if (ids.length === every.length) return "Each zip holds the whole restore, every part.";
  const names = ids.map((id) => `\u201c${labels[id] ?? id}\u201d`);
  const held =
    names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  if (sizes.length === 0) return `Each zip holds ${held}.`;
  const least = kilobytes(Math.min(...sizes));
  const most = kilobytes(Math.max(...sizes));
  return `Each zip holds ${held}: ${least === most ? least : `${least} to ${most}`}.`;
}

/** What the visitor's browser says of itself: its system as a download's `data-system`, and its Firefox major version. */
export interface Detected {
  /** `linux`, `windows`, or `macos`; undefined for any other or a phone. */
  readonly system: string | undefined;
  /** Undefined when the browser is not Firefox. */
  readonly firefox: number | undefined;
  /** Whether it runs on a phone or tablet, where Firefox loads no user stylesheets. */
  readonly mobile: boolean;
}

/**
 * Reads the user agent string. A guess, since a browser may say anything:
 * the page always offers every download beside it.
 */
export function detectBrowser(userAgent: string): Detected {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/.test(userAgent);
  const firefox = /\bFirefox\/(\d+)/.exec(userAgent)?.[1];
  let system: string | undefined;
  if (mobile) system = undefined;
  else if (/Windows/.test(userAgent)) system = "windows";
  else if (/Macintosh|Mac OS X/.test(userAgent)) system = "macos";
  else if (/Linux|X11/.test(userAgent)) system = "linux";
  return { system, firefox: firefox === undefined ? undefined : Number(firefox), mobile };
}

/** Which download the page puts first for the visitor, if any, and what it says about the guess. */
export interface Recommendation {
  readonly pick: { readonly version: string; readonly system: string } | undefined;
  /** Said beside the download, or in its place; empty when the guess fits a download exactly. */
  readonly notice: string;
}

/**
 * The download for the visitor's system and Firefox version: the version
 * whose major number they run, or else the newest release's, or the newest
 * offered if none is a release's, and a notice whenever the guess does not fit a
 * download exactly. A beta or Nightly is never what someone gets whose
 * version is not offered.
 */
export function recommend(
  offered: readonly {
    readonly version: string;
    readonly release: boolean;
    readonly name: string;
    readonly system: string;
  }[],
  systems: Readonly<Record<string, string>>,
  detected: Detected,
): Recommendation {
  const major = (version: string) => Number(version.split(".")[0]);
  const versions = [...new Set(offered.map(({ version }) => version))].sort(
    (a, b) => major(b) - major(a),
  );
  const newest = versions[0];
  if (newest === undefined) return { pick: undefined, notice: "" };
  const isRelease = (version: string) =>
    offered.some((each) => each.version === version && each.release);
  const fallback = versions.find(isRelease) ?? newest;
  if (detected.mobile) {
    return {
      pick: undefined,
      notice:
        "Firefox on phones and tablets cannot load these stylesheets. Open this page on a computer, or choose a download below.",
    };
  }
  const version = versions.find((each) => major(each) === detected.firefox) ?? fallback;
  const system = offered.find(
    (each) => each.version === version && each.system === detected.system,
  )?.system;
  if (system === undefined) {
    return { pick: undefined, notice: "Choose your system below." };
  }
  const pick = { version, system };
  const name = offered.find((each) => each.version === version)?.name ?? `Firefox ${version}`;
  if (detected.firefox === undefined) {
    return {
      pick,
      notice: `This browser is not Firefox. Here is the download for ${name} on ${systems[system] ?? system}.`,
    };
  }
  if (major(version) !== detected.firefox) {
    return {
      pick,
      notice: `You are running Firefox ${detected.firefox}, but this download is made for ${name}. On another version, parts of the window may look wrong.`,
    };
  }
  return { pick, notice: "" };
}

/** What the page tells the picker: the parts, their labels, the systems' names, and for each version and system the whole restore's zip and the files and zips of its other selections. */
export interface PickerManifest {
  readonly parts: PartList;
  readonly labels: Readonly<Record<string, string>>;
  /** Each system's name by its `data-system`. */
  readonly systems: Readonly<Record<string, string>>;
  readonly downloads: readonly {
    readonly version: string;
    /** Whether the version is the release's, which a visitor whose version is not offered gets. */
    readonly release: boolean;
    /** The version as the page names it, `firefoxName` in `site.ts`. */
    readonly name: string;
    /** Short build and compatibility note for the recommended download. */
    readonly checked: string;
    /** As in the download's `data-system`. */
    readonly system: string;
    /** The whole restore's zip, which needs no script. */
    readonly file: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly pieces: PartPieces;
    readonly zips: readonly SelectionZip[];
  }[];
}

/**
 * Puts the download for the visitor's browser first, shows the choice of
 * parts, and makes every download link follow it: ticking an area ticks the
 * base and keeps it ticked, with a note, as every area needs it. Runs in the
 * browser only; without it the page lists every download of the whole
 * restore, as it gives with everything ticked.
 */
export function start(): void {
  const data = document.getElementById("yesterfox-manifest");
  if (!data) return;
  const { parts, labels, systems, downloads } = JSON.parse(
    data.textContent ?? "",
  ) as PickerManifest;
  const everything = selectionKey(parts, [parts.base, ...parts.areas, parts.content]);
  const fetchBytes = async (href: string) => {
    const response = await fetch(href);
    if (!response.ok) throw new Error(`${href} could not be loaded (${response.status})`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const pickBox = document.querySelector<HTMLElement>(".pick");
  const others = document.querySelector<HTMLDetailsElement>("details.others");
  const progress = document.querySelector<HTMLElement>(".progress");
  const { pick, notice } = recommend(downloads, systems, detectBrowser(navigator.userAgent));
  const noticeBox = document.querySelector<HTMLElement>(".pick-notice");
  if (noticeBox) {
    noticeBox.textContent = notice;
    noticeBox.hidden = notice === "";
  }
  const primary = pickBox?.querySelector<HTMLAnchorElement>("a.download");
  const picked = pick
    ? downloads.find((each) => each.version === pick.version && each.system === pick.system)
    : undefined;
  if (pickBox && primary && picked) {
    primary.dataset.version = picked.version;
    primary.dataset.system = picked.system;
    primary.setAttribute("href", `downloads/${picked.file}`);
    const target = pickBox.querySelector<HTMLElement>(".pick-target");
    if (target) {
      target.textContent = `${picked.name}\u00a0·\u00a0${systems[picked.system] ?? picked.system}`;
    }
    // A notice already says when the visitor's version is not the one checked.
    const checked = pickBox.querySelector<HTMLElement>(".pick-checked");
    if (checked && notice === "") checked.textContent = picked.checked;
    pickBox.hidden = false;
    if (others) {
      others.open = false;
      const summary = others.querySelector("summary");
      if (summary) summary.textContent = "Other systems and versions";
    }
  } else if (pickBox && noticeBox) {
    // No download fits: the notice stands where the button would, above the list.
    pickBox.hidden = false;
    primary?.closest(".pick-main")?.setAttribute("hidden", "");
  }

  const rows = [...document.querySelectorAll<HTMLAnchorElement>("a.download")]
    .filter((link) => link.dataset.version && link.dataset.system)
    .map((link) => {
      const row = link.closest<HTMLElement>(".dl, .pick-main");
      const entry = downloads.find(
        (each) => each.version === link.dataset.version && each.system === link.dataset.system,
      );
      const whole = {
        file: entry?.file ?? "",
        sha256: entry?.sha256 ?? "",
        size: kilobytes(entry?.bytes ?? 0),
        href: link.getAttribute("href") ?? "",
      };
      return {
        link,
        file: row?.querySelector<HTMLElement>(".file"),
        hash: row?.querySelector<HTMLElement>(".hash"),
        size: row?.querySelector<HTMLElement>(".size"),
        entry,
        whole,
      };
    });

  const form = document.querySelector<HTMLFieldSetElement>("fieldset.parts");
  const boxes = form ? [...form.querySelectorAll<HTMLInputElement>('input[name="part"]')] : [];
  const base = boxes.find((box) => box.value === parts.base);
  const locked = form?.querySelector<HTMLElement>(".locked");
  const selection = form?.querySelector<HTMLElement>(".selection");
  const all = [parts.base, ...parts.areas, parts.content];
  const chosenNow = () =>
    boxes.length > 0 ? boxes.filter((box) => box.checked).map((box) => box.value) : all;
  const show = () => {
    const anyArea = boxes.some((box) => box.checked && parts.areas.includes(box.value));
    if (base) {
      if (anyArea) base.checked = true;
      base.disabled = anyArea;
    }
    if (locked) locked.hidden = !anyArea;
    const chosen = chosenNow();
    const key = selectionKey(parts, chosen);
    const sizes: number[] = [];
    for (const { link, file, hash, size, entry, whole } of rows) {
      const state = linkStateFor(parts, chosen, whole, entry?.zips);
      link.setAttribute("href", state.href);
      link.toggleAttribute("download", state.download);
      link.setAttribute("aria-disabled", String(state.disabled));
      if (file) file.textContent = state.file;
      if (hash) hash.textContent = state.sha256;
      if (size) size.textContent = state.size;
      const zip = entry?.zips.find((each) => each.key === key);
      if (zip && link !== primary) sizes.push(zip.bytes);
    }
    if (selection) selection.textContent = describeSelection(parts, labels, chosen, sizes);
    const custom = document.querySelector<HTMLElement>(".pick-custom");
    if (custom) custom.hidden = key === everything;
    const primaryFile = pickBox?.querySelector<HTMLElement>(".file");
    if (primaryFile) primaryFile.hidden = key !== everything;
    if (progress)
      progress.textContent =
        key === "none" ? "Choose at least one part under “Customise parts”." : "";
  };

  for (const { link, entry } of rows) {
    link.addEventListener("click", async (event) => {
      const chosen = chosenNow();
      const key = selectionKey(parts, chosen);
      if (key === everything) return;
      event.preventDefault();
      const zip = entry?.zips.find((each) => each.key === key);
      const planned = entry && planZip(parts, chosen, entry.pieces);
      if (!zip || !planned || link.dataset.busy) return;
      link.dataset.busy = "true";
      const say = (text: string) => {
        if (progress) progress.textContent = text;
      };
      say(`Putting ${zip.file} together…`);
      try {
        const bytes = await assembleSelection(planned, zip, fetchBytes);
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
        say(`${zip.file} is ready: its SHA-256 is the one the page lists for it.`);
      } catch (error) {
        say(`Nothing was downloaded: ${error instanceof Error ? error.message : String(error)}.`);
      } finally {
        delete link.dataset.busy;
      }
    });
  }
  for (const box of boxes) box.addEventListener("change", show);
  const customise = document.querySelector<HTMLElement>("details.customise");
  if (customise && form) customise.hidden = false;
  show();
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
    normalise,
    selectionKey,
    planUserChrome,
    planZip,
    linkStateFor,
    kilobytes,
    describeSelection,
    detectBrowser,
    recommend,
    start,
  ];
  return `${SCRIPT_HEADER}"use strict";\n\n${functions.map(String).join("\n\n")}\n\nstart();\n`;
}
