// The stylesheets that Firefox's main window loads, taken from a running
// browser: what applies where, in which order, and its source as written.

import postcss, { type Root } from "postcss";
import type { BuildPin, Platform } from "../firefox/pins.ts";
import type { Scene } from "../firefox/scenes.ts";
import { withBrowser } from "../firefox/session.ts";
import type { MarionetteClient } from "../marionette/client.ts";

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  appinfo: { version: string };
};

/**
 * What the browser reports about its stylesheets, in one scene or in several
 * taken together. Sheets are named by URL; those without one get a made-up name.
 */
export interface LoadedSheets {
  readonly documentUrl: string;
  /** The document's own stylesheets, in the order they apply. */
  readonly document: readonly string[];
  /**
   * For each kind of element with a shadow tree, the stylesheets of such a
   * tree, in order. Elements of one kind can load different lists, so there
   * is one entry per distinct list.
   */
  readonly shadow: Readonly<Record<string, readonly (readonly string[])[]>>;
  /** Source text of every sheet named above and of every sheet one of them imports. */
  readonly texts: Readonly<Record<string, string>>;
  /**
   * The kinds of element, by tag name, that the window held when probed, in
   * the document or a shadow tree, except `unprobedHosts`. If such a kind
   * has a shadow tree, its stylesheets are among those above.
   */
  readonly elementKinds: readonly string[];
  /**
   * Kinds of element whose shadow tree was still empty when probed. What
   * rules such an element or the elements slotted into it will have once
   * the tree is filled is not known.
   */
  readonly unprobedHosts: readonly string[];
}

/** What the build's CSS engine says, whatever the window shows. */
export interface EngineFacts {
  /**
   * For every CSS property name the build knows, aliases and shorthands
   * included, the longhand properties that a declaration of it sets.
   */
  readonly longhands: Readonly<Record<string, readonly string[]>>;
  /**
   * Colour keywords in the sheets that only Firefox's own stylesheets may
   * use, such as `-moz-headerbar`. A user stylesheet may write them out, but
   * a declaration of its own that receives one through `var()` is invalid.
   */
  readonly reservedColors: readonly string[];
}

/** Everything the generator asks a running browser. */
export interface SheetProbe extends LoadedSheets, EngineFacts {}

// Provided by Firefox to scripts that run in the browser UI.
declare const InspectorUtils: {
  getCSSPropertyNames(options: {
    includeAliases: boolean;
    includeShorthands: boolean;
    includeExperimentals: boolean;
  }): string[];
  getSubpropertiesForCSSProperty(name: string): string[];
  supports(declaration: string, options: { chrome: boolean }): boolean;
};

/** The tree a sheet applies in: the document, or the shadow trees of these kinds of element. */
export type Tree = "document" | { readonly hosts: readonly string[] };

/** One stylesheet as it applies in one tree. */
export interface SheetOccurrence {
  readonly url: string;
  readonly tree: Tree;
  readonly root: Root;
  /** Conditions of the `@import` rules that lead to the sheet, outermost first. */
  readonly importConditions: readonly string[];
}

/** Runs inside Firefox, in the browser window. */
export async function collectSheets(): Promise<LoadedSheets> {
  const texts: Record<string, string> = {};
  const toFetch = new Set<string>();
  const unnamed = new Map<CSSStyleSheet, string>();

  const nameOf = (sheet: CSSStyleSheet): string => {
    if (sheet.href) {
      noteImports(sheet);
      toFetch.add(sheet.href);
      return sheet.href;
    }
    let name = unnamed.get(sheet);
    if (name === undefined) {
      name = `unnamed:${unnamed.size}`;
      unnamed.set(sheet, name);
      texts[name] = Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
    }
    return name;
  };
  const noteImports = (sheet: CSSStyleSheet) => {
    for (const rule of sheet.cssRules) {
      if (rule instanceof CSSImportRule && rule.styleSheet?.href) {
        toFetch.add(rule.styleSheet.href);
        noteImports(rule.styleSheet);
      }
    }
  };
  const sheetsOf = (tree: Document | ShadowRoot) =>
    [...tree.styleSheets, ...tree.adoptedStyleSheets].map(nameOf);

  // Firefox's own shadow trees for form controls and the like have no
  // stylesheets that a `revert` would undo.
  type Inner = ShadowRoot & { isUAWidget?: () => boolean };
  const innerOf = (element: Element): ShadowRoot | undefined => {
    const inner = (element as Element & { openOrClosedShadowRoot?: Inner | null })
      .openOrClosedShadowRoot;
    return inner && !inner.isUAWidget?.() ? inner : undefined;
  };

  // Panels and menus fill their shadow tree, stylesheets included, when they
  // are first shown. Have them do it now, and wait for the stylesheets.
  const pending: ShadowRoot[] = [];
  const initialise = (tree: Document | ShadowRoot) => {
    for (const element of tree.querySelectorAll("*")) {
      const inner = innerOf(element);
      if (!inner) continue;
      try {
        (element as Element & { ensureInitialized?: () => void }).ensureInitialized?.();
      } catch {
        // It stays among the hosts that could not be probed.
      }
      pending.push(inner);
      initialise(inner);
    }
  };
  initialise(document);
  const loading = () =>
    pending.some((inner) =>
      [...inner.querySelectorAll("link")].some(
        (link) => link.rel === "stylesheet" && !(link as HTMLLinkElement).sheet,
      ),
    );
  for (let waited = 0; loading() && waited < 10_000; waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const shadow: Record<string, string[][]> = {};
  const filled = new Set<string>();
  const present = new Set<string>();
  const visit = (tree: Document | ShadowRoot) => {
    for (const element of tree.querySelectorAll("*")) {
      present.add(element.localName);
      const inner = innerOf(element);
      if (!inner) continue;
      if (inner.firstChild) filled.add(element.localName);
      const lists = shadow[element.localName] ?? [];
      shadow[element.localName] = lists;
      const list = sheetsOf(inner);
      if (list.length > 0 && !lists.some((known) => known.join("\n") === list.join("\n"))) {
        lists.push(list);
      }
      visit(inner);
    }
  };
  const ofDocument = sheetsOf(document);
  visit(document);

  for (const url of toFetch) texts[url] = await (await fetch(url)).text();

  const unprobedHosts = Object.keys(shadow).filter((kind) => !filled.has(kind));
  const elementKinds = [...present].filter((kind) => !unprobedHosts.includes(kind));
  return {
    documentUrl: document.documentURI,
    document: ofDocument,
    shadow,
    texts,
    elementKinds: elementKinds.sort(),
    unprobedHosts: unprobedHosts.sort(),
  };
}

/**
 * Asks the engine about its properties, and which of the words are colours
 * in Firefox's own stylesheets only. Runs inside Firefox.
 */
export function collectEngineFacts(words: string[]): EngineFacts {
  const longhands: Record<string, string[]> = {};
  const names = InspectorUtils.getCSSPropertyNames({
    includeAliases: true,
    includeShorthands: true,
    includeExperimentals: true,
  });
  for (const name of names) {
    try {
      longhands[name] = InspectorUtils.getSubpropertiesForCSSProperty(name);
    } catch {
      // Firefox does not answer for some properties of its own, which are longhands.
      longhands[name] = [name];
    }
  }
  const isColor = (word: string, chrome: boolean) =>
    InspectorUtils.supports(`color: ${word}`, { chrome });
  return {
    longhands,
    reservedColors: words.filter((word) => isColor(word, true) && !isColor(word, false)).sort(),
  };
}

/** Every word that stands in the value of some declaration of the sheets. */
export function wordsInValues(texts: Readonly<Record<string, string>>): string[] {
  const words = new Set<string>();
  for (const [url, text] of Object.entries(texts)) {
    postcss.parse(text, { from: url }).walkDecls((declaration) => {
      const bare = declaration.value.replace(/"[^"]*"|'[^']*'|url\([^)]*\)/g, " ");
      for (const [word] of bare.matchAll(/(?<![\w#.-])-?[a-zA-Z_][\w-]*(?![\w-]*\()/g)) {
        words.add(word);
      }
    });
  }
  return [...words].sort();
}

/**
 * Puts what was probed in several scenes together. A kind of element counts
 * as read if its shadow tree was filled in one of them. Throws if the scenes
 * disagree on what this cannot represent: the document's own list of sheets
 * or the text of a sheet.
 */
export function mergeLoadedSheets(probes: readonly LoadedSheets[]): LoadedSheets {
  const [first, ...rest] = probes;
  if (first === undefined) throw new Error("Nothing was probed.");
  const texts: Record<string, string> = {};
  const shadow: Record<string, string[][]> = {};
  const present = new Set<string>();
  const filled = new Set<string>();
  const unfilled = new Set<string>();

  // A sheet without a URL is named by its position among those of one
  // probe, so the same name may stand for different sheets in two probes.
  const unnamedTexts = new Map<string, string>();
  const renamed = (probe: LoadedSheets) => {
    const names = new Map<string, string>();
    for (const [name, text] of Object.entries(probe.texts)) {
      if (!name.startsWith("unnamed:")) {
        if ((texts[name] ?? text) !== text) {
          throw new Error(`The sheet ${name} has different text in two scenes.`);
        }
        texts[name] = text;
        continue;
      }
      let merged = unnamedTexts.get(text);
      if (merged === undefined) {
        merged = `unnamed:${unnamedTexts.size}`;
        unnamedTexts.set(text, merged);
        texts[merged] = text;
      }
      names.set(name, merged);
    }
    return (name: string) => names.get(name) ?? name;
  };

  let ofDocument: string[] | undefined;
  for (const probe of [first, ...rest]) {
    const name = renamed(probe);
    const list = probe.document.map(name);
    ofDocument ??= list;
    if (probe.documentUrl !== first.documentUrl || list.join("\n") !== ofDocument.join("\n")) {
      throw new Error("Two scenes differ in the document or its list of sheets.");
    }
    for (const [kind, lists] of Object.entries(probe.shadow)) {
      const known = shadow[kind] ?? [];
      shadow[kind] = known;
      for (const list of lists.map((list) => list.map(name))) {
        if (!known.some((other) => other.join("\n") === list.join("\n"))) known.push(list);
      }
      (probe.unprobedHosts.includes(kind) ? unfilled : filled).add(kind);
    }
    for (const kind of [...probe.elementKinds, ...probe.unprobedHosts]) present.add(kind);
  }
  const unprobedHosts = [...unfilled].filter((kind) => !filled.has(kind)).sort();
  return {
    documentUrl: first.documentUrl,
    document: ofDocument ?? [],
    shadow,
    texts,
    elementKinds: [...present].filter((kind) => !unprobedHosts.includes(kind)).sort(),
    unprobedHosts,
  };
}

/**
 * Asks the given build, with the design asked for showing (Proton unless
 * `nova`), which stylesheets its main window loads in each of the scenes,
 * and puts the answers together. Throws if a browser is not the pinned
 * version or does not show that design.
 */
export async function probeSheets(
  binary: string,
  platform: Platform,
  pin: BuildPin,
  scenes: readonly (Scene | undefined)[] = [undefined],
  nova = false,
): Promise<SheetProbe> {
  const state = { nova, density: "normal", scheme: "light" } as const;
  const probes: LoadedSheets[] = [];
  for (const scene of scenes) {
    probes.push(
      await withBrowser(
        binary,
        platform,
        { ...state, ...(scene ? { scene } : {}) },
        async (client) => {
          await expectBuild(client, pin, nova);
          return client.executeScript(collectSheets, []);
        },
      ),
    );
  }
  const sheets = mergeLoadedSheets(probes);
  // The engine is the same whatever the window shows, so any browser can be asked.
  const facts = await withBrowser(binary, platform, state, async (client) => {
    await expectBuild(client, pin, nova);
    return client.executeScript(collectEngineFacts, [wordsInValues(sheets.texts)]);
  });
  return { ...sheets, ...facts };
}

/**
 * Throws unless the browser is the pinned version and shows the design asked
 * for. A build that locks the Nova pref, as 162.0 does, ignores what it is
 * started with, and a generator fed by it would read the wrong design.
 */
export async function expectBuild(
  client: MarionetteClient,
  pin: BuildPin,
  nova: boolean,
): Promise<void> {
  const reported = await client.executeScript(reportBuild, []);
  if (reported.version !== pin.version || reported.nova !== nova) {
    throw new Error(
      `Expected Firefox ${pin.version} with Nova ${nova ? "on" : "off"}; the browser reports ${reported.version} with Nova ${reported.nova ? "on" : "off"}.`,
    );
  }
}

/** The version of the browser and whether Nova is on. Runs inside Firefox. */
function reportBuild(): { version: string; nova: boolean } {
  return {
    version: Services.appinfo.version,
    nova: Services.prefs.getBoolPref("browser.nova.enabled"),
  };
}

/**
 * Lays the probed sheets out as they apply: the document's, then those of
 * shadow trees, each list in cascade order with imported sheets ahead of the
 * sheet that imports them. A sheet that several kinds of element load
 * appears once for all of them, and a sheet that one shadow tree loads twice
 * appears where it applies last. Throws on what this layout cannot represent.
 */
export function sheetOccurrences(probe: SheetProbe): SheetOccurrence[] {
  const roots = new Map<string, Root>();
  const rootOf = (url: string): Root => {
    let root = roots.get(url);
    if (!root) {
      const text = probe.texts[url];
      if (text === undefined) throw new Error(`The probe has no text for ${url}.`);
      root = postcss.parse(text, { from: url });
      roots.set(url, root);
    }
    return root;
  };

  interface Placed {
    readonly url: string;
    readonly importConditions: readonly string[];
  }
  const expand = (url: string, conditions: readonly string[], out: Placed[]): Placed[] => {
    rootOf(url).walkAtRules("import", (rule) => {
      const match = /^(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*(.*)$/s.exec(rule.params);
      if (!match?.[1]) throw new Error(`Cannot read the import in ${url}: ${rule.params}`);
      const condition = (match[2] ?? "").trim();
      if (/\b(layer|supports)\b/.test(condition)) {
        throw new Error(`Imports into a layer or under @supports are not modelled: ${rule.params}`);
      }
      const target = new URL(match[1], url).href;
      expand(target, condition ? [...conditions, condition] : conditions, out);
    });
    out.push({ url, importConditions: conditions });
    return out;
  };
  const expandAll = (urls: readonly string[]) => urls.flatMap((url) => expand(url, [], []));
  const idOf = (placed: Placed) => [placed.url, ...placed.importConditions].join("\n");

  const occurrences: SheetOccurrence[] = expandAll(probe.document).map((placed) => ({
    ...placed,
    tree: "document",
    root: rootOf(placed.url),
  }));

  // Merge the per-element lists into one order that agrees with each of them:
  // a sheet goes in once every sheet that some element loads before it is in.
  const known = new Map<string, Placed>();
  const hosts = new Map<string, string[]>();
  const before = new Map<string, Set<string>>();
  const perTree = Object.entries(probe.shadow).flatMap(([host, lists]) =>
    lists.map((urls) => ({ host, list: expandAll(urls) })),
  );
  for (const { host, list } of perTree) {
    let previous: string | undefined;
    const lastAt = new Map(list.map((placed, index) => [idOf(placed), index]));
    for (const [index, placed] of list.entries()) {
      const id = idOf(placed);
      if (lastAt.get(id) !== index) continue;
      if (!known.has(id)) {
        known.set(id, placed);
        hosts.set(id, []);
        before.set(id, new Set());
      }
      const loadedBy = hosts.get(id) as string[];
      if (!loadedBy.includes(host)) loadedBy.push(host);
      if (previous !== undefined && previous !== id) before.get(id)?.add(previous);
      previous = id;
    }
  }
  const merged: Placed[] = [];
  const placedIds = new Set<string>();
  while (placedIds.size < known.size) {
    const next = [...known.keys()].find(
      (id) =>
        !placedIds.has(id) &&
        [...(before.get(id) ?? [])].every((earlier) => placedIds.has(earlier)),
    );
    if (next === undefined) {
      throw new Error("Shadow trees load the same stylesheets in conflicting orders.");
    }
    placedIds.add(next);
    merged.push(known.get(next) as Placed);
  }
  for (const placed of merged) {
    occurrences.push({
      ...placed,
      tree: { hosts: hosts.get(idOf(placed)) as string[] },
      root: rootOf(placed.url),
    });
  }
  return occurrences;
}

/** The namespace prefixes that the sheets declare. Their selectors are carried over with them. */
export function namespacesOf(occurrences: readonly SheetOccurrence[]): Record<string, string> {
  const namespaces: Record<string, string> = {};
  for (const occurrence of occurrences) {
    occurrence.root.walkAtRules("namespace", (rule) => {
      const match = /^(?:([\w-]+)\s+)?(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?$/.exec(
        rule.params.trim(),
      );
      if (!match?.[2])
        throw new Error(`Cannot read @namespace ${rule.params} in ${occurrence.url}`);
      const [, prefix, url] = match;
      // A default namespace narrows unprefixed selectors to its elements. That
      // is not carried over: such selectors match any namespace in the restore.
      if (prefix === undefined) return;
      if ((namespaces[prefix] ?? url) !== url) {
        throw new Error(`Stylesheets declare the namespace prefix ${prefix} differently.`);
      }
      namespaces[prefix] = url;
    });
  }
  return namespaces;
}
