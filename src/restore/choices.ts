// What a visitor can choose to install: the restore's two parts, each one of
// its stylesheets, and the three choices made of them that the pipeline
// checks and the site offers; and the parts by area that replace them
// (`SELECTABLE`) once the pipeline checks those (docs/decisions/selectable-parts.md).

import type { RestoreSheets } from "./restore.ts";

/** A part of the restore that a visitor can tick. */
export type PartId = "look" | "icons";

/**
 * Each part with the label the site's checkbox gives it (the owner's,
 * 2026-12-10) and the stylesheet it is: everything but the icons is
 * `userChrome.css`, and Proton's icons are `userContent.css`.
 */
export const PARTS: Readonly<
  Record<PartId, { readonly label: string; readonly sheet: keyof RestoreSheets }>
> = {
  look: { label: "Proton look", sheet: "chrome" },
  icons: { label: "Proton icons", sheet: "content" },
};

/** A set of parts that the pipeline checks and the site offers. Ticking neither is refused. */
export type ChoiceId = "both" | "look" | "icons";

export interface Choice {
  readonly id: ChoiceId;
  /** The folder the check writes it to, beside the target's reports; `chrome` is the whole restore. */
  readonly folder: string;
  readonly parts: readonly PartId[];
}

/** Every choice, the whole restore first. */
export const CHOICES: readonly Choice[] = [
  { id: "both", folder: "chrome", parts: ["look", "icons"] },
  { id: "look", folder: "chrome-look", parts: ["look"] },
  { id: "icons", folder: "chrome-icons", parts: ["icons"] },
];

/** The restore's sheets as `choice` ships them: the sheet of a part not chosen has no parts. */
export function sheetsOf(choice: Choice, sheets: RestoreSheets): RestoreSheets {
  const has = (sheet: keyof RestoreSheets) =>
    choice.parts.some((part) => PARTS[part].sheet === sheet);
  return {
    chrome: has("chrome") ? sheets.chrome : [],
    content: has("content") ? sheets.content : [],
  };
}

/**
 * What a visitor can tick under the restore in parts (the design of the
 * area parts in docs/decisions/selectable-parts.md), in the order the site
 * shows them and a selection's key names them. The labels are the owner's
 * (2026-12-10).
 * `colours` is the restore's token part, which every area needs; each area
 * is the property part held to one area of the window (`AREAS` in
 * `src/generate/areas.ts`); `icons` is `userContent.css`.
 */
export const SELECTABLE = [
  { id: "colours", label: "Proton base", sheet: "chrome" },
  { id: "tabs", label: "Tabs", sheet: "chrome" },
  { id: "window", label: "Toolbars and window", sheet: "chrome" },
  { id: "urlbar", label: "Address bar", sheet: "chrome" },
  { id: "sidebar", label: "Sidebar", sheet: "chrome" },
  { id: "menus", label: "Menus and panels", sheet: "chrome" },
  { id: "icons", label: "Proton icons", sheet: "content" },
] as const satisfies readonly {
  readonly id: string;
  readonly label: string;
  readonly sheet: keyof RestoreSheets;
}[];

/** A part a visitor can tick. */
export type SelectableId = (typeof SELECTABLE)[number]["id"];

/** A part of `userChrome.css`: the colours or an area, each one file. */
export type ChromePartId = Exclude<SelectableId, "icons">;

/** An area of the window, whose part holds Proton's property rules for it alone. */
export type AreaId = Exclude<ChromePartId, "colours">;

/** The parts of `userChrome.css` in the order a selection joins them. */
export const CHROME_PARTS: readonly ChromePartId[] = SELECTABLE.flatMap((part) =>
  part.sheet === "chrome" ? [part.id] : [],
);

/** The areas, in `SELECTABLE`'s order. */
export const AREA_IDS: readonly AreaId[] = CHROME_PARTS.filter(
  (id): id is AreaId => id !== "colours",
);
