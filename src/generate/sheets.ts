// The stylesheets that Firefox's main window loads, taken from a running
// browser: what applies where, in which order, and its source as written.

import postcss, { type Root } from "postcss";
import type { Platform } from "../firefox/pins.ts";
import { withBrowser } from "../firefox/session.ts";

/** What the browser reports. Sheets are named by URL; those without one get a made-up name. */
export interface SheetProbe {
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
}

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
export async function collectSheets(): Promise<SheetProbe> {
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

  const shadow: Record<string, string[][]> = {};
  const visit = (tree: Document | ShadowRoot) => {
    for (const element of tree.querySelectorAll("*")) {
      const inner = (element as Element & { openOrClosedShadowRoot?: ShadowRoot | null })
        .openOrClosedShadowRoot;
      if (!inner) continue;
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
  return { documentUrl: document.documentURI, document: ofDocument, shadow, texts };
}

/** Asks the given build, with Proton showing, which stylesheets its main window loads. */
export function probeSheets(binary: string, platform: Platform): Promise<SheetProbe> {
  return withBrowser(
    binary,
    platform,
    { nova: false, density: "normal", scheme: "light" },
    (client) => client.executeScript(collectSheets, []),
  );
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
