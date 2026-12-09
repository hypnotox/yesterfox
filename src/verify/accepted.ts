// The differences the checks accept: what the restore knowingly leaves, on
// which systems, builds, and scenes, and why. This is the list published as
// what the restore cannot bring back, so every entry is a claim to users.

import type { Difference } from "../compare/compare.ts";
import type { Platform } from "../firefox/pins.ts";

/**
 * - `notRestored`: Nova changes the properties, and the restore cannot put
 *   them back.
 * - `gone`: on a target, the element that Nova changed is missing or cannot
 *   be paired with 161's, so whether its properties are put back cannot be
 *   judged.
 * - `novaNew`: a Nova rule that only the target has changes the properties.
 */
export type AcceptedKind = "notRestored" | "gone" | "novaNew";

export interface Accepted {
  readonly kind: AcceptedKind;
  /** The element's key, as in a capture. */
  readonly key: string;
  /** The properties or box names accepted on the element: required, except for `gone`, which takes them all and names none. */
  readonly names: readonly string[];
  readonly systems: readonly Platform[];
  /** Exact pinned versions, such as `161.0`. */
  readonly versions: readonly string[];
  /** Names of scenes in `SCENES`; every scene if left out. */
  readonly scenes?: readonly string[];
  /** One sentence for users: what they see. */
  readonly what: string;
  /** Why the restore cannot do better. */
  readonly reason: string;
  /** Where it was measured or what causes it: a report artifact, or a file and line. */
  readonly evidence: string;
}

/** Where a difference was found. */
export interface Where {
  readonly platform: Platform;
  readonly version: string;
  readonly scene: string;
}

/** One build's whole run of the check. */
export interface Run {
  readonly platform: Platform;
  readonly version: string;
  readonly scenes: readonly string[];
  /** The kinds the run asked `accepting` about; an entry of another kind could not have matched. */
  readonly kinds: readonly AcceptedKind[];
}

/** How an entry fared in a run. */
export interface Use {
  readonly entry: Accepted;
  /** Whether the run could have matched the entry. */
  readonly inRange: boolean;
  /** The entry's properties that matched at least once; `""` stands for a `gone` entry's key. */
  readonly used: readonly string[];
  /** Those that were in range and matched nothing. */
  readonly stale: readonly string[];
}

const NOTIFICATION_ICON = "#tabpanel-1/box:1/vbox:1/notification-message:1>>/div:1/div:1";
const NOTIFICATION_ICON_REASON =
  "Nova places the box around the icon with a rule for the inside of the bar's shadow tree (`:host(.infobar) .icon-container`), and a user stylesheet cannot say 'inside this kind of element only'.";
const NOTIFICATION_ICON_SOURCE =
  "toolkit/content/global/elements/infobar.css:100-105 in 161.0, inside the Nova block at :78";

export const ACCEPTED: readonly Accepted[] = [
  {
    kind: "notRestored",
    key: NOTIFICATION_ICON,
    names: ["align-self", "margin-top"],
    systems: ["linux", "win32", "darwin"],
    versions: ["161.0"],
    scenes: ["splitViewNotification"],
    what: "The icon of a notification bar is placed by Nova's rule, lined up with the first line of the bar's text instead of centred.",
    reason: NOTIFICATION_ICON_REASON,
    evidence: `${NOTIFICATION_ICON_SOURCE}; remaining-splitViewNotification-*.json of Reference run 48371479063 on all three systems`,
  },
  {
    kind: "notRestored",
    key: NOTIFICATION_ICON,
    names: ["box.y"],
    systems: ["win32", "darwin"],
    versions: ["161.0"],
    scenes: ["splitViewNotification"],
    what: "On Windows and macOS that leaves the icon of a notification bar up to three pixels higher than Proton has it.",
    reason: NOTIFICATION_ICON_REASON,
    evidence: `${NOTIFICATION_ICON_SOURCE}; remaining-splitViewNotification-*.json of Reference run 48371479063 on Windows and macOS (3 px on macOS, 0.5 px on Windows); on Linux the box stays in place`,
  },
  {
    kind: "notRestored",
    key: `${NOTIFICATION_ICON}/img:1`,
    names: ["box.y"],
    systems: ["win32", "darwin"],
    versions: ["161.0"],
    scenes: ["splitViewNotification"],
    what: "On Windows and macOS that leaves the icon of a notification bar up to three pixels higher than Proton has it.",
    reason: NOTIFICATION_ICON_REASON,
    evidence: `${NOTIFICATION_ICON_SOURCE}; remaining-splitViewNotification-*.json of Reference run 48371479063 on Windows and macOS; on Linux the icon stays in place`,
  },
];

export function applies(entry: Accepted, where: Where): boolean {
  return (
    entry.systems.includes(where.platform) &&
    entry.versions.includes(where.version) &&
    (entry.scenes === undefined || entry.scenes.includes(where.scene))
  );
}

/** Whether the entry is about this difference: its key, and one of its properties unless the key is gone. */
export function matches(entry: Accepted, difference: Pick<Difference, "key" | "name">): boolean {
  return (
    entry.key === difference.key && (entry.kind === "gone" || entry.names.includes(difference.name))
  );
}

/** What an entry's use is recorded as, per property, or per key for `gone`. */
const slotsOf = (entry: Accepted): readonly string[] =>
  entry.kind === "gone" ? [""] : entry.names;
const useOf = (index: number, slot: string) => `${index}:${slot}`;

/**
 * Accepts a difference found at `where` by the first entry of `kind` that
 * applies there and matches it, and says which entry and property took it,
 * as `index:name` (`index:` for a `gone` entry); undefined if none does.
 */
export function accepting(
  entries: readonly Accepted[],
  where: Where,
  kind: AcceptedKind,
): (difference: Difference) => string | undefined {
  const candidates = entries.flatMap((entry, index) =>
    entry.kind === kind && applies(entry, where) ? [{ entry, index }] : [],
  );
  return (difference) => {
    const found = candidates.find(({ entry }) => matches(entry, difference));
    if (!found) return undefined;
    return useOf(found.index, found.entry.kind === "gone" ? "" : difference.name);
  };
}

/** For every entry, whether `ran` could match it and which of its properties `used`, as returned by `accepting`, holds. */
export function usage(
  entries: readonly Accepted[],
  used: ReadonlySet<string>,
  ran: Run,
): readonly Use[] {
  return entries.map((entry, index) => {
    const inRange =
      ran.kinds.includes(entry.kind) &&
      entry.systems.includes(ran.platform) &&
      entry.versions.includes(ran.version) &&
      (entry.scenes === undefined || entry.scenes.some((scene) => ran.scenes.includes(scene)));
    const slots = slotsOf(entry);
    const matched = slots.filter((slot) => used.has(useOf(index, slot)));
    return {
      entry,
      inRange,
      used: matched,
      stale: inRange ? slots.filter((slot) => !matched.includes(slot)) : [],
    };
  });
}

/**
 * Every property of an entry that `ran` could have matched and that matched
 * nothing over all its scenes and states: the difference is gone, or the
 * entry is wider than what it accepts, and either way it no longer tells
 * users the truth.
 */
export function staleEntries(
  entries: readonly Accepted[],
  used: ReadonlySet<string>,
  ran: Run,
): readonly { entry: Accepted; name: string }[] {
  return usage(entries, used, ran).flatMap(({ entry, stale }) =>
    stale.map((name) => ({ entry, name })),
  );
}
