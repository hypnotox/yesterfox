// What a visitor can choose to install: the restore's two parts, each one of
// its stylesheets, and the three choices made of them that the pipeline
// checks and the site offers (docs/decisions/selectable-parts.md).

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
