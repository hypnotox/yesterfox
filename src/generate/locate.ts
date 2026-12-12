// The locate pass of the restore in parts: where in the target's window the
// elements are that each subject of the property part reaches, by area, so
// that an area's part can leave out what never shows in it (the design of
// the area parts in docs/decisions/selectable-parts.md).

import type { BuildPin, Platform } from "../firefox/pins.ts";
import { SCENES } from "../firefox/scenes.ts";
import { allEnded, withBrowser } from "../firefox/session.ts";
import type { MarionetteClient } from "../marionette/client.ts";
import { AREA_IDS, type AreaId } from "../restore/choices.ts";
import { AREAS, type Located, subjectKey } from "./areas.ts";
import { expectBuild, type Tree } from "./sheets.ts";
import { BUILT_DIFFERENTLY } from "./structure.ts";

/** What a rule of the property part is about: its tree and its base selector, as `subjectKey` takes them. */
export interface Subject {
  readonly tree: Tree;
  readonly base: string;
}

/** Where an element sits: an area, or a part of the window left to Nova (`BUILT_DIFFERENTLY`). */
export type Place = AreaId | "nova";

/**
 * A subject's selector as written, then ever looser: without namespace
 * prefixes, `:is()` and `:where()` of one selector unwrapped, and plain
 * pseudo-classes other than `:root` and `:host` dropped; then without the
 * functional pseudo-classes of `FUNCTIONS` and attribute selectors; then only
 * its last compound. A form that a combinator would start, or that lost the
 * subject's own compound whole, is "", for none: what is left of it would
 * match the subject's ancestors or siblings instead. The last compound is
 * taken from the loosest form that kept the subject's own. The looser forms
 * find elements in states and builds that the scenes do not show, at the
 * cost of finding some the subject never reaches.
 */
export type Candidates = readonly [string, string, string, string];

const FUNCTIONS = [
  ":not",
  ":-moz-locale-dir",
  ":state",
  ":has",
  ":where",
  ":is",
  ":nth-child",
  ":nth-of-type",
  ":nth-last-child",
  ":-moz-lwtheme",
  ":host-context",
  ":dir",
  ":lang",
  ":-moz-window-inactive",
];

/** The forms of `Candidates` for a base selector. */
export function candidates(base: string): Candidates {
  const loose = withoutPlainPseudoClasses(
    unwrapSingle(base.replace(/\b(xul|html|svg)\|/g, "").replace(/\*\|/g, "")),
  );
  let looser = loose;
  for (const name of FUNCTIONS) looser = withoutCalls(looser, name);
  looser = looser.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ");
  const kept = [looser, loose].find(keepsSubject);
  return [usable(base), usable(loose), usable(looser), kept ? lastCompound(kept.trim()) : ""];
}

/**
 * Whether `form` still holds the subject's own compound: it does not end in
 * a combinator or a space, which is all that is left when that compound was
 * removed whole.
 */
function keepsSubject(form: string): boolean {
  return form.trim() !== "" && !/[\s>+~]$/.test(form);
}

/** `form` trimmed if it holds the subject's own compound and no combinator starts it, else "". */
function usable(form: string): string {
  const trimmed = form.trim();
  return keepsSubject(form) && !/^[>+~]/.test(trimmed) ? trimmed : "";
}

/** The last compound of a selector: what follows its last combinator outside parentheses and brackets. */
function lastCompound(selector: string): string {
  let depth = 0;
  for (let at = selector.length - 1; at >= 0; at--) {
    const ch = selector[at] as string;
    if (ch === ")" || ch === "]") depth++;
    else if (ch === "(" || ch === "[") depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) return selector.slice(at + 1);
  }
  return selector;
}

function withoutPlainPseudoClasses(selector: string): string {
  return selector.replace(/:(?!root\b)(?!host\b)[\w-]+(?![\w(-])/g, "");
}

/** `selector` without every call of the functional pseudo-class `name`, arguments included. */
function withoutCalls(selector: string, name: string): string {
  let out = selector;
  for (;;) {
    const at = out.indexOf(`${name}(`);
    if (at < 0) return out;
    let depth = 0;
    let end = at + name.length;
    for (; end < out.length; end++) {
      if (out[end] === "(") depth++;
      else if (out[end] === ")" && --depth === 0) break;
    }
    out = out.slice(0, at) + out.slice(end + 1);
  }
}

/** `selector` with every `:is()` and `:where()` that holds a single selector replaced by it. */
function unwrapSingle(selector: string): string {
  let out = selector;
  for (let changed = true; changed; ) {
    changed = false;
    const call = /(^|[\s>+~(])(:is|:where)\(/g;
    for (let match = call.exec(out); match; match = call.exec(out)) {
      const open = match.index + match[0].length - 1;
      let depth = 0;
      let end = open;
      let several = false;
      for (; end < out.length; end++) {
        const ch = out[end];
        if (ch === "(") depth++;
        else if (ch === ")" && --depth === 0) break;
        else if (ch === "," && depth === 1) several = true;
      }
      if (!several) {
        const name = match[2] as string;
        out = out.slice(0, open - name.length) + out.slice(open + 1, end) + out.slice(end + 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/** What one candidate found in one scene. */
export interface Hit {
  /** The places of the elements it matched among the document's elements. */
  readonly document: readonly Place[];
  /** The places of the elements it matched inside shadow trees, templates in them included. */
  readonly shadow: readonly Place[];
  /**
   * Whether one of those elements, apart for the document and for shadow
   * trees, sits in a widget that customizing can move to another area:
   * inside a customization target or the palette, with no area root between.
   */
  readonly movable: { readonly document: boolean; readonly shadow: boolean };
}

/** What `locateIn` reports about one scene. */
export interface SceneLocation {
  /** Per subject, in the order given, and per form of `Candidates`: what it found, or null for no form or one the browser refuses. */
  readonly found: readonly (readonly (Hit | null)[])[];
  /**
   * Elements whose id or class names a part left to Nova but that sit
   * outside it, as `tag#id.class`; the premise of dead subjects wants none.
   */
  readonly misnamed: readonly string[];
  /** How many elements the scene's document, shadow trees and templates hold. */
  readonly elements: number;
  /** How many elements each area root matches, for the roots that match any. */
  readonly roots: Readonly<Record<string, number>>;
  /** The places of the customization targets and the palette. */
  readonly targets: readonly Place[];
}

/**
 * Runs inside Firefox: finds what each list of candidate selectors matches
 * in the window as it is, among the document's elements, those of every
 * shadow tree other than built-in widgets', and those of every template,
 * after having panels and menus fill their shadow trees. An element's place
 * is read up through its parents, shadow hosts and the template that holds
 * its content: inside `apart` it is "nova", else the area of its
 * innermost root other than the window's, else the window. Only its source
 * is sent, so it uses nothing from this module.
 */
export function locateIn(
  lists: string[][],
  areas: { id: AreaId; roots: string[] }[],
  apart: string,
  target: string,
  deadNames: string[],
): SceneLocation {
  const innerOf = (element: Element): ShadowRoot | undefined => {
    // biome-ignore lint/suspicious/noExplicitAny: chrome-only API
    const inner = (element as any).openOrClosedShadowRoot;
    return inner && !inner.isUAWidget?.() ? inner : undefined;
  };
  const trees: (Document | ShadowRoot | DocumentFragment)[] = [document];
  const holder = new Map<Node, Element>();
  const walk = (tree: Document | ShadowRoot | DocumentFragment) => {
    for (const element of tree.querySelectorAll("*")) {
      try {
        // biome-ignore lint/suspicious/noExplicitAny: chrome-only API
        (element as any).ensureInitialized?.();
      } catch {}
      const inner = innerOf(element);
      if (inner) {
        trees.push(inner);
        walk(inner);
      }
      if (element.localName === "template" && (element as HTMLTemplateElement).content) {
        const content = (element as HTMLTemplateElement).content;
        holder.set(content, element);
        trees.push(content);
        walk(content);
      }
    }
  };
  walk(document);

  const others = areas.filter((area) => area.id !== "window");
  const up = (at: Element): Element | null => {
    const rootNode = at.getRootNode();
    return at.parentElement ?? (rootNode as ShadowRoot).host ?? holder.get(rootNode) ?? null;
  };
  const known = new Map<Element, { place: Place; movable: boolean }>();
  const placeOf = (element: Element): { place: Place; movable: boolean } => {
    const cached = known.get(element);
    if (cached) return cached;
    let area: AreaId | undefined;
    let movable = false;
    let result: { place: Place; movable: boolean } | undefined;
    for (let at: Element | null = element; at; at = up(at)) {
      if (at.matches(apart)) {
        result = { place: "nova", movable: false };
        break;
      }
      if (area) continue;
      area = others.find((each) => each.roots.some((root) => at?.matches(root)))?.id;
      if (at !== element && at.matches(target)) movable = true;
    }
    result ??= { place: area ?? "window", movable };
    known.set(element, result);
    return result;
  };
  // In a shadow tree: its root node is a shadow root, or the content of a
  // template that is in one.
  const inShadow = (element: Element): boolean => {
    let node: Node = element.getRootNode();
    for (;;) {
      if (node instanceof ShadowRoot) return true;
      const template = holder.get(node);
      if (!template) return false;
      node = template.getRootNode();
    }
  };

  let elements = 0;
  const misnamed: string[] = [];
  const roots: Record<string, number> = {};
  const targets = new Set<Place>();
  for (const tree of trees) {
    for (const element of tree.querySelectorAll("*")) {
      elements++;
      for (const area of areas) {
        for (const root of area.roots)
          if (element.matches(root)) roots[root] = (roots[root] ?? 0) + 1;
      }
      if (element.matches(target)) targets.add(placeOf(element).place);
      const named = `${element.id} ${element.getAttribute("class") ?? ""}`;
      if (deadNames.some((name) => named.includes(name)) && placeOf(element).place !== "nova") {
        misnamed.push(`${element.localName}#${element.id}.${element.getAttribute("class") ?? ""}`);
      }
    }
  }

  const found = lists.map((forms) =>
    forms.map((form) => {
      if (!form) return null;
      const document = new Set<Place>();
      const shadow = new Set<Place>();
      const movable = { document: false, shadow: false };
      try {
        for (const tree of trees) {
          for (const element of tree.querySelectorAll(form)) {
            const where = inShadow(element) ? "shadow" : "document";
            const { place, movable: moves } = placeOf(element);
            (where === "shadow" ? shadow : document).add(place);
            if (moves) movable[where] = true;
          }
        }
      } catch {
        return null;
      }
      return { document: [...document].sort(), shadow: [...shadow].sort(), movable };
    }),
  );
  return { found, misnamed, elements, roots, targets: [...targets].sort() };
}

/** The answers of every scene, for the subjects in the order asked. */
export interface RawLocation {
  readonly subjects: readonly Subject[];
  /** By the name of the scene in `SCENES`. */
  readonly scenes: Readonly<Record<string, SceneLocation>>;
}

/**
 * Elements that a customizing user can move widgets into, and the palette
 * that holds the widgets no toolbar shows, from which they can be added to
 * any of them.
 */
export const CUSTOMIZATION_TARGET = ".customization-target, #BrowserToolbarPalette";

/**
 * The names of the parts left to Nova, as their elements' ids and classes
 * carry them: a subject that names one can only ever match inside it, if
 * `checkDeadPremise` holds.
 */
const DEAD_NAMES = BUILT_DIFFERENTLY.map((selector) => {
  const name = /^\.([\w-]+)$/.exec(selector)?.[1];
  if (!name) throw new Error(`The part left to Nova ${selector} is not a single class.`);
  return name;
});

/** Whether a subject's selector names a part left to Nova. */
const namesNova = (subject: Subject) => DEAD_NAMES.some((name) => subject.base.includes(name));

/**
 * Asks the target, with Nova on, where each subject's elements are: one
 * browser for each scene of `SCENES`, all at once. Throws if a browser is
 * not the pinned build with Nova on, or a subject is given twice.
 */
export async function locateSubjects(
  binary: string,
  platform: Platform,
  pin: BuildPin,
  subjects: readonly Subject[],
): Promise<RawLocation> {
  const keys = new Set(subjects.map((subject) => subjectKey(subject.tree, subject.base)));
  if (keys.size !== subjects.length) throw new Error("A subject is given twice to be located.");
  const lists = subjects.map((subject) => [...candidates(subject.base)]);
  const areas = AREAS.map((area) => ({ id: area.id, roots: [...area.roots] }));
  const apart = BUILT_DIFFERENTLY.join(", ");
  const answers = await allEnded(
    Object.entries(SCENES).map(([name, scene]) =>
      withBrowser(
        binary,
        platform,
        { nova: true, density: "normal", scheme: "light", ...(scene ? { scene } : {}) },
        async (client: MarionetteClient) => {
          await expectBuild(client, pin, true);
          const location = await client.executeScript(locateIn, [
            lists,
            areas,
            apart,
            CUSTOMIZATION_TARGET,
            [...DEAD_NAMES],
          ]);
          return [name, location] as const;
        },
      ),
    ),
  );
  return { subjects, scenes: Object.fromEntries(answers) };
}

/**
 * Of `subjects`, by `subjectKey`, those that the reference build's window
 * has with Proton showing, in any scene of `SCENES`: one browser for each,
 * all at once. A subject counts as there if its selector, or the selector
 * with its plain pseudo-classes or also its attributes and functions taken
 * out, matches an element in the document or a shadow tree, so that an
 * element Proton has counts in a state that no scene shows. Throws if a
 * browser is not the pinned build with Nova off, or if none is there.
 */
export async function findInProton(
  binary: string,
  platform: Platform,
  pin: BuildPin,
  subjects: readonly Subject[],
): Promise<string[]> {
  // The selector as written, then the looser forms; not the last compound
  // alone, which names a kind of element rather than an element Proton had.
  const lists = subjects.map((subject) => candidates(subject.base).slice(0, 3));
  const answers = await allEnded(
    Object.values(SCENES).map((scene) =>
      withBrowser(
        binary,
        platform,
        { nova: false, density: "normal", scheme: "light", ...(scene ? { scene } : {}) },
        async (client: MarionetteClient) => {
          await expectBuild(client, pin, false);
          // No areas and nothing apart: only whether a form matches counts.
          return client.executeScript(locateIn, [lists, [], ":not(*)", CUSTOMIZATION_TARGET, []]);
        },
      ),
    ),
  );
  const found = subjects
    .filter((_, index) =>
      answers.some((scene) =>
        (scene.found[index] ?? []).some(
          (hit) => hit !== null && hit.document.length + hit.shadow.length > 0,
        ),
      ),
    )
    .map((subject) => subjectKey(subject.tree, subject.base));
  // Proton's window has the root and most of what a target restyles, so
  // finding none of it means the question failed, not that nothing is there.
  if (subjects.length > 0 && found.length === 0) {
    throw new Error(`Proton's window has none of the ${subjects.length} subjects asked about.`);
  }
  return found;
}

/** How `placeSubjects` places what it cannot or need not place where it was found. */
export interface PlaceOptions {
  /**
   * Whether to call unplaced subjects that name a part left to Nova dead,
   * so that no part keeps them (pruning policy P2 and later).
   */
  readonly dropDead: boolean;
  /**
   * Whether a subject found in a widget that customizing can move also
   * belongs to every area that holds a customization target in some scene.
   */
  readonly customizable: boolean;
}

/**
 * Where each subject belongs, from the answers of every scene: the union of
 * the areas that any form of it found in any scene, apart for the document
 * and for shadow trees. A subject found only inside a part left to Nova is
 * placed in no area if it names that part, and is unplaced otherwise. One
 * that nothing found is unplaced, and dead as well if asked and it names a
 * part left to Nova. Throws if a scene answers for another number of
 * subjects.
 */
export function placeSubjects(raw: RawLocation, options: PlaceOptions): Located {
  const scenes = Object.entries(raw.scenes);
  for (const [name, scene] of scenes) {
    if (scene.found.length !== raw.subjects.length) {
      throw new Error(
        `The scene ${name} answers for ${scene.found.length} subjects instead of ${raw.subjects.length}.`,
      );
    }
  }
  const movableTo = scenes.flatMap(([, scene]) => scene.targets);
  const placed = new Map<string, { document: readonly AreaId[]; shadow: readonly AreaId[] }>();
  const unplaced = new Set<string>();
  const dead = new Set<string>();
  raw.subjects.forEach((subject, index) => {
    const key = subjectKey(subject.tree, subject.base);
    const hits = scenes
      .flatMap(([, scene]) => scene.found[index] ?? [])
      .filter((hit) => hit !== null);
    const document = hits.flatMap((hit) => hit.document);
    const shadow = hits.flatMap((hit) => hit.shadow);
    // Found only inside a part left to Nova, a subject that does not name
    // it may reach an area in a state the scenes do not show, as the search
    // one-offs do in the old search bar's popup.
    const onlyNova = [...document, ...shadow].every((place) => place === "nova");
    if (document.length + shadow.length === 0 || (onlyNova && !namesNova(subject))) {
      unplaced.add(key);
      if (options.dropDead && namesNova(subject)) dead.add(key);
      return;
    }
    const widened = (places: Place[], tree: keyof Hit["movable"]) =>
      options.customizable && hits.some((hit) => hit.movable[tree])
        ? [...places, ...movableTo]
        : places;
    placed.set(key, {
      document: areasOf(widened(document, "document")),
      shadow: areasOf(widened(shadow, "shadow")),
    });
  });
  return { placed, unplaced, dead };
}

/** The areas among `places`, once each, in `AREA_IDS`' order. */
function areasOf(places: readonly Place[]): AreaId[] {
  return AREA_IDS.filter((id) => places.includes(id));
}

/**
 * The premise of dead subjects: no scene shows an element named like a part
 * left to Nova outside it. One problem for each scene that does.
 */
export function checkDeadPremise(raw: RawLocation): string[] {
  return Object.entries(raw.scenes)
    .filter(([, scene]) => scene.misnamed.length > 0)
    .map(
      ([name, scene]) =>
        `In the scene ${name}, elements named like a part left to Nova sit outside it, so a subject naming it may reach an area: ${scene.misnamed.slice(0, 10).join(", ")} (${scene.misnamed.length} in all).`,
    );
}

/** By scene, how many elements each root of every area matches, 0 for none. */
export function rootCounts(raw: RawLocation): Record<string, Record<string, number>> {
  const roots = AREAS.flatMap((area) => area.roots);
  return Object.fromEntries(
    Object.entries(raw.scenes).map(([name, scene]) => [
      name,
      Object.fromEntries(roots.map((root) => [root, scene.roots[root] ?? 0])),
    ]),
  );
}

/**
 * One problem for each area root that matches no element in any scene, as
 * when Firefox renames it: the area would then miss what it starts, and
 * that would show only where the element does.
 */
export function checkRoots(
  counts: Readonly<Record<string, Readonly<Record<string, number>>>>,
): string[] {
  const scenes = Object.values(counts);
  return AREAS.flatMap((area) =>
    area.roots
      .filter((root) => scenes.every((scene) => (scene[root] ?? 0) === 0))
      .map(
        (root) =>
          `The root ${root} of the area ${area.id} matches no element in any scene; Firefox may have renamed it.`,
      ),
  );
}
