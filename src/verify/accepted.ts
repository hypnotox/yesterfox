// The differences the checks accept: what the restore knowingly leaves, on
// which systems, builds, and scenes, and why. This is the list published as
// what the restore cannot bring back, so every entry is a claim to users.

import type { Difference } from "../compare/compare.ts";
import { type Platform, REFERENCE_BUILD } from "../firefox/pins.ts";

/** What every entry says: where it holds, and the claim to users. */
interface Claim {
  readonly systems: readonly Platform[];
  /** Exact pinned versions of a target, such as `162.0`. */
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

/** Proton's value and the target's with the restore, which a difference holds as `a` and `b`. */
export interface Pinned {
  readonly proton: string;
  readonly restored: string;
}

/** The target with the restore keeps other values than Proton on the element's properties, and the restore cannot put them back. */
export interface NotRestored extends Claim {
  readonly kind: "notRestored";
  /** The element's key, as in a capture. */
  readonly key: string;
  /** The properties or box names accepted on the element. */
  readonly names: readonly string[];
  /**
   * The only values accepted on the one property in `names`, so that another
   * change of it still fails. Required for box names, with one system: where
   * an element sits differs from system to system.
   */
  readonly values?: Pinned;
}

/** A Nova rule that only the target has changes the properties; goes with rule (j) of `assessTarget`. */
export interface NovaNew extends Claim {
  readonly kind: "novaNew";
  readonly key: string;
  readonly names: readonly string[];
}

/** Elements Proton has and the target has not, each root with everything inside it. */
export interface Gone extends Claim {
  readonly kind: "gone";
  readonly keys: readonly string[];
}

/** Elements the target has and Proton has not, each root with everything inside it. */
export interface Added extends Claim {
  readonly kind: "added";
  readonly keys: readonly string[];
  /**
   * The properties the restore may change inside the roots, the target
   * against the target with the restore; it may change no other. Never
   * geometry, which is accepted only with pinned values.
   */
  readonly restores?: readonly string[];
}

export type Accepted = NotRestored | NovaNew | Gone | Added;
export type AcceptedKind = Accepted["kind"];

/** What a check found: a difference, or for `gone` and `added` an element's key alone. */
export interface Found {
  readonly key: string;
  readonly name?: string;
  readonly a?: string;
  readonly b?: string;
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
  /** The entry's slots that matched at least once: properties, roots, and `restores <property>`. */
  readonly used: readonly string[];
  /** Those that were in range and matched nothing. */
  readonly stale: readonly string[];
}

export const ACCEPTED: readonly Accepted[] = [];

export function applies(entry: Accepted, where: Where): boolean {
  return (
    entry.systems.includes(where.platform) &&
    entry.versions.includes(where.version) &&
    (entry.scenes === undefined || entry.scenes.includes(where.scene))
  );
}

/** Whether `key` is `root` or inside it, through a child `/`, a shadow tree `>>`, or a pseudo-element `::`. */
export function isWithin(key: string, root: string): boolean {
  if (!key.startsWith(root)) return false;
  const rest = key.slice(root.length);
  return rest === "" || rest.startsWith("/") || rest.startsWith(">>") || rest.startsWith("::");
}

const INSIDE = "inside ";
const RESTORES = "restores ";

/**
 * The slot of an entry that takes what was found: the property for an entry
 * on one element, which must hold the pinned values if any. For `gone` and
 * `added`, the root when the root itself was found, and `inside <root>` for
 * an element inside it: that takes the element too, but does not count as
 * using the root, so a root that is not itself gone or added is stale.
 */
function slotOf(entry: Accepted, found: Found): string | undefined {
  if (entry.kind === "gone" || entry.kind === "added") {
    const root = entry.keys.find((key) => isWithin(found.key, key));
    if (root === undefined) return undefined;
    return found.key === root ? root : INSIDE + root;
  }
  if (entry.key !== found.key || found.name === undefined) return undefined;
  if (!entry.names.includes(found.name)) return undefined;
  const pin = entry.kind === "notRestored" ? entry.values : undefined;
  if (pin && (found.a !== pin.proton || found.b !== pin.restored)) return undefined;
  return found.name;
}

/** Whether the entry is about what was found: see `accepting`. */
export function matches(entry: Accepted, found: Found): boolean {
  return slotOf(entry, found) !== undefined;
}

const slotsOf = (entry: Accepted): readonly string[] => {
  if (entry.kind === "gone") return entry.keys;
  if (entry.kind === "added") {
    return [...entry.keys, ...(entry.restores ?? []).map((name) => RESTORES + name)];
  }
  return entry.names;
};
const useOf = (index: number, slot: string) => `${index}:${slot}`;

/**
 * Accepts what was found at `where` by the first entry of `kind` that applies
 * there and matches it, and says which entry and slot took it, as
 * `index:slot`; undefined if none does. An entry on one element takes the
 * properties it names, with the pinned values if it pins any; a `gone` or
 * `added` entry takes every element inside one of its roots, whatever it is
 * asked about, and names the root if the element is the root, or
 * `inside <root>`.
 */
export function accepting(
  entries: readonly Accepted[],
  where: Where,
  kind: AcceptedKind,
): (found: Found) => string | undefined {
  const candidates = entries.flatMap((entry, index) =>
    entry.kind === kind && applies(entry, where) ? [{ entry, index }] : [],
  );
  return (found) => {
    for (const { entry, index } of candidates) {
      const slot = slotOf(entry, found);
      if (slot !== undefined) return useOf(index, slot);
    }
    return undefined;
  };
}

/**
 * Accepts a difference between the target and the target with the restore,
 * found at `where` on an element inside a root of an `added` entry that
 * applies there, if the entry names the property in `restores`, as
 * `index:restores <property>`; undefined if none does.
 */
export function restoring(
  entries: readonly Accepted[],
  where: Where,
): (difference: Pick<Difference, "key" | "name">) => string | undefined {
  const candidates = entries.flatMap((entry, index) =>
    entry.kind === "added" && applies(entry, where) ? [{ entry, index }] : [],
  );
  return (difference) => {
    const found = candidates.find(
      ({ entry }) =>
        entry.restores?.includes(difference.name) &&
        entry.keys.some((root) => isWithin(difference.key, root)),
    );
    return found && useOf(found.index, RESTORES + difference.name);
  };
}

/** For every entry, whether `ran` could match it and which of its slots `used`, as returned by `accepting` and `restoring`, holds. */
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

/** A slot of an entry in words, for a problem. */
function labelOf(entry: Accepted, slot: string): string {
  if (entry.kind === "gone") return `${slot} and everything inside it`;
  if (entry.kind !== "added") return `${entry.key} ${slot}`;
  if (!slot.startsWith(RESTORES)) return `${slot} and everything inside it`;
  return `${slot.slice(RESTORES.length)} restored inside ${entry.keys.join(", ")}`;
}

/**
 * Every slot of an entry that `ran` could have matched and that matched
 * nothing over all its scenes and states: the difference is gone, or the
 * entry is wider than what it accepts, and either way it no longer tells
 * users the truth. Each root of a `gone` or `added` entry, which must itself
 * have been found, and each property an `added` entry restores, is held to
 * this on its own.
 */
export function staleEntries(
  entries: readonly Accepted[],
  used: ReadonlySet<string>,
  ran: Run,
): readonly { entry: Accepted; slot: string; label: string }[] {
  return usage(entries, used, ran).flatMap(({ entry, stale }) =>
    stale.map((slot) => ({ entry, slot, label: labelOf(entry, slot) })),
  );
}

const REFERENCE_VERSIONS = new Set(Object.values(REFERENCE_BUILD).map(({ version }) => version));
const isGeometry = (name: string) => name.startsWith("box.");
const repeats = (list: readonly string[]) => new Set(list).size !== list.length;

/** Why an entry cannot stand, one sentence each; none for a sound entry. */
function refusalsOf(entry: Accepted): readonly string[] {
  const found: string[] = [];
  if (entry.systems.length === 0 || repeats(entry.systems))
    found.push("names no system, or one twice.");
  if (entry.versions.length === 0 || repeats(entry.versions))
    found.push("names no version, or one twice.");
  const reference = entry.versions.filter((version) => REFERENCE_VERSIONS.has(version));
  if (reference.length > 0) {
    found.push(
      `names the reference build ${reference.join(", ")}; accepted differences are for a target.`,
    );
  }
  if (!entry.what || !entry.reason || !entry.evidence)
    found.push("lacks what users see, the reason, or the evidence.");
  if (entry.kind === "gone" || entry.kind === "added") {
    if (entry.keys.length === 0 || repeats(entry.keys)) found.push("names no root, or one twice.");
    for (const key of entry.keys) {
      if (entry.keys.some((root) => root !== key && isWithin(key, root))) {
        found.push(`${key} is inside another of its roots.`);
      }
    }
    if (entry.kind === "added" && entry.restores) {
      if (entry.restores.length === 0 || repeats(entry.restores)) {
        found.push("restores no property, or one twice.");
      }
      for (const name of entry.restores.filter(isGeometry)) {
        found.push(
          `restores ${name}, but geometry is accepted only with values pinned for one system.`,
        );
      }
    }
    return found;
  }
  if (entry.names.length === 0 || repeats(entry.names))
    found.push("names no property, or one twice.");
  const pinned = entry.kind === "notRestored" && entry.values !== undefined;
  if (pinned && entry.names.length > 1) {
    found.push(
      `pins values for ${entry.names.length} properties; an entry with pinned values names one.`,
    );
  }
  for (const name of entry.names.filter(isGeometry)) {
    if (!pinned || entry.systems.length !== 1) {
      found.push(
        `${name} is geometry, so its entry pins Proton's and the restore's values for one system.`,
      );
    }
  }
  return found;
}

/**
 * Why the entries cannot stand, each as `<keys>: <why>`: an entry must say
 * where it holds and what users see, why, and on what evidence; name the
 * properties or roots it takes, each once; name only targets, since accepted
 * differences are for a target; pin values for one property only; and pin
 * the values of geometry for one system, never letting the restore change it
 * on an `added` entry.
 */
export function refusals(entries: readonly Accepted[]): readonly string[] {
  return entries.flatMap((entry) => {
    const keys =
      entry.kind === "gone" || entry.kind === "added" ? entry.keys.join(", ") : entry.key;
    return refusalsOf(entry).map((why) => `${keys}: ${why}`);
  });
}
