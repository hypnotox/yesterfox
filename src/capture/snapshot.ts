// The part of a capture that runs inside Firefox, in the browser window.

import type { Capture, CapturedElement, Condition } from "./model.ts";

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  appinfo: { version: string; appBuildID: string; OS: string };
};
declare const InspectorUtils: {
  isInheritedProperty(document: Document, name: string): boolean;
  getMatchingCSSRules(element: Element): CSSRule[];
};

/**
 * Snapshots the window repeatedly and returns once `repeats` consecutive
 * snapshots, `intervalMs` apart, are identical. Throws if that has not
 * happened within `budgetMs`. With `recordDeclared`, also records what the
 * rules that apply to each element declare, once, after the window has
 * settled. Runs inside Firefox: only its source is sent, so it must not use
 * anything else from this module.
 */
export async function snapshotWhenStable(
  intervalMs: number,
  repeats: number,
  budgetMs: number,
  markerProperty: string,
  alsoRecord: string[],
  mark: string,
  recordDeclared: boolean,
): Promise<Capture> {
  type Snapshot = Omit<Capture, "settled" | "declared">;
  // What the entries of the latest snapshot's `elements` are, in their order:
  // an element, or for a pseudo-element the index of its element's entry.
  let nodes: (Element | number)[] = [];
  const snapshot = (): Snapshot => {
    const rootStyle = getComputedStyle(document.documentElement);
    const logicalAlias = /(^|-)(block|inline)(-|$)|^border-(start|end)-(start|end)-radius$/;
    const properties: string[] = [];
    for (let i = 0; i < rootStyle.length; i++) {
      const name = rootStyle.item(i);
      if (!name.startsWith("--") && !logicalAlias.test(name)) properties.push(name);
    }
    properties.sort();
    // Custom properties are asked for by name: listing them through the
    // computed style leaves some out and repeats others.
    properties.push(...alsoRecord);

    const values: string[] = [];
    const valueIndex = new Map<string, number>();
    const intern = (value: string) => {
      let index = valueIndex.get(value);
      if (index === undefined) {
        index = values.length;
        values.push(value);
        valueIndex.set(value, index);
      }
      return index;
    };
    const round = (n: number) => Math.round(n * 100) / 100;

    // Ids that Firefox counts up say nothing about which element this is: the
    // URL bar's list gives a row a new number each time it updates the row
    // (`getUniqueId` in `UrlbarView.mjs`), and how often that happens depends
    // on how the results come in. Such elements are keyed by where they are.
    const countedId = /^(?:urlbarView-row|aria-activedescendant-target)-\d+(?:-|$)/;
    const names = (id: string, ids: Map<string, number>) =>
      id !== "" && !countedId.test(id) && ids.get(id) === 1;

    // What tells an element apart from others in its place, for pairing the
    // elements of two builds: never a class or a state attribute, which
    // change with what the element shows.
    const hintAttributes = ["href", "src", "data-l10n-id", "anonid", "part", "name"];
    const hintOf = (element: Element) => {
      for (const name of hintAttributes) {
        const value = element.getAttribute(name);
        if (value) return `${element.localName}[${name}=${value}]`;
      }
      return element.localName;
    };

    nodes = [];
    const elements: Omit<CapturedElement, "parent">[] = [];
    // `treeKey` prefixes every key of one tree; `parentKey` is the key of `parent`.
    const walk = (
      parent: ParentNode,
      parentKey: string,
      treeKey: string,
      ids: Map<string, number>,
      inMarked: boolean,
    ) => {
      const position = new Map<string, number>();
      for (const element of parent.children) {
        const nth = (position.get(element.localName) ?? 0) + 1;
        position.set(element.localName, nth);
        const key = names(element.id, ids)
          ? `${treeKey}#${element.id}`
          : `${parentKey}/${element.localName}:${nth}`;
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const marked = inMarked || (mark !== "" && element.matches(mark));
        const at = nodes.length;
        nodes.push(element);
        elements.push({
          key,
          hint: intern(hintOf(element)),
          box: [round(box.x), round(box.y), round(box.width), round(box.height)],
          style: properties.map((name) => intern(style.getPropertyValue(name))),
          marked,
        });
        // A pseudo-element exists where its `content` is not `none`. An
        // element without a computed style, as in a closed menu, has none
        // for its pseudo-elements either: their `content` is empty. Firefox
        // has no box to read for a pseudo-element.
        for (const pseudo of ["::before", "::after"]) {
          const pseudoStyle = getComputedStyle(element, pseudo);
          const content = pseudoStyle.getPropertyValue("content");
          if (content === "none" || content === "") continue;
          nodes.push(at);
          elements.push({
            key: `${key}${pseudo}`,
            hint: intern(pseudo),
            box: [],
            style: properties.map((name) => intern(pseudoStyle.getPropertyValue(name))),
            marked,
          });
        }
        const shadow = (element as Element & { openOrClosedShadowRoot?: ShadowRoot | null })
          .openOrClosedShadowRoot;
        if (shadow) walkTree(shadow, `${key}>>`, marked);
        walk(element, key, treeKey, ids, marked);
      }
    };
    const walkTree = (tree: Document | ShadowRoot, treeKey: string, inMarked: boolean) => {
      const ids = new Map<string, number>();
      for (const element of tree.querySelectorAll("[id]")) {
        ids.set(element.id, (ids.get(element.id) ?? 0) + 1);
      }
      walk(tree, treeKey, treeKey, ids, inMarked);
    };
    walkTree(document, "", false);

    // Styles are inherited along the flattened tree: a slotted element
    // inherits from its slot, and a shadow tree's children from the host.
    const indexOf = new Map(nodes.map((node, index) => [node, index]));
    const inheritsFrom = (node: Element | number): number => {
      // A pseudo-element inherits from its element.
      if (typeof node === "number") return node;
      const flattened = (node as Element & { flattenedTreeParentNode?: Node | null })
        .flattenedTreeParentNode;
      const tree = node.parentNode;
      const candidates = [flattened, tree instanceof ShadowRoot ? tree.host : tree];
      for (const candidate of candidates) {
        const index = candidate instanceof Element ? indexOf.get(candidate) : undefined;
        if (index !== undefined) return index;
      }
      return -1;
    };

    return {
      firefox: {
        version: Services.appinfo.version,
        buildId: Services.appinfo.appBuildID,
        os: Services.appinfo.OS,
      },
      state: {
        novaEnabled: Services.prefs.getBoolPref("browser.nova.enabled"),
        density: document.documentElement.getAttribute("uidensity") ?? "normal",
        darkScheme: matchMedia("(prefers-color-scheme: dark)").matches,
        restoreMarker: rootStyle.getPropertyValue(markerProperty).trim(),
        theme: document.documentElement.getAttribute("theme-effective-id") ?? "",
        width: innerWidth,
        height: innerHeight,
      },
      properties,
      inherited: properties.map((name) => InspectorUtils.isInheritedProperty(document, name)),
      values,
      elements: elements.map((element, index) => ({
        key: element.key,
        hint: element.hint,
        parent: inheritsFrom(nodes[index] as Element | number),
        box: element.box,
        style: element.style,
        marked: element.marked,
      })),
    };
  };

  // What tells two snapshots apart, for the one who has to find out why the
  // window does not settle: that cannot be looked at afterwards.
  const whatChanged = (a: Snapshot, b: Snapshot): string[] => {
    const before = new Map(a.elements.map((element) => [element.key, element]));
    const after = new Set(b.elements.map((element) => element.key));
    const changed = a.elements
      .filter((element) => !after.has(element.key))
      .map((element) => `${element.key} went`);
    for (const element of b.elements) {
      const old = before.get(element.key);
      if (!old) {
        changed.push(`${element.key} came`);
        continue;
      }
      const [hintBefore, hintAfter] = [a.values[old.hint], b.values[element.hint]];
      if (hintBefore !== hintAfter) changed.push(`${element.key} ${hintBefore} to ${hintAfter}`);
      if (String(old.box) !== String(element.box)) {
        changed.push(`${element.key} box ${old.box} to ${element.box}`);
      }
      for (const [index, name] of b.properties.entries()) {
        const from = a.values[old.style[index] as number];
        const to = b.values[element.style[index] as number];
        if (from !== to) changed.push(`${element.key} ${name} ${from} to ${to}`);
      }
    }
    // Where elements stand, what they inherit from, which are marked, and
    // the state the browser reports.
    if (changed.length === 0) {
      changed.push(`something else, with the state now ${JSON.stringify(b.state)}`);
    }
    return changed;
  };

  // What the rules that apply to each element set, by the conditions they
  // stand under: Firefox lists the rules that apply, whose styles list the
  // longhands they set.
  const declaredOn = (
    elements: readonly (Element | number)[],
  ): NonNullable<Capture["declared"]> => {
    const conditions: Condition[][] = [];
    const conditionIndex = new Map<string, number>();
    const names: string[] = [];
    const nameIndex = new Map<string, number>();
    const internIn = <T>(list: T[], index: Map<string, number>, value: T, text: string) => {
      let at = index.get(text);
      if (at === undefined) {
        at = list.length;
        list.push(value);
        index.set(text, at);
      }
      return at;
    };
    const chainOf = (rule: CSSRule): Condition[] => {
      const chain: Condition[] = [];
      for (let at: CSSRule | null = rule; at; ) {
        const parent: CSSRule | null = at.parentRule ?? at.parentStyleSheet?.ownerRule ?? null;
        if (parent instanceof CSSImportRule) {
          const supports = (parent as CSSImportRule & { supportsText: string | null }).supportsText;
          if (supports) chain.unshift({ name: "supports", params: supports });
          if (parent.media.mediaText)
            chain.unshift({ name: "media", params: parent.media.mediaText });
        } else if (parent && "conditionText" in parent) {
          const name = parent.constructor.name.replace(/^CSS|Rule$/g, "").toLowerCase();
          chain.unshift({ name, params: String(parent.conditionText) });
        }
        at = parent;
      }
      return chain;
    };
    const chains = new Map<CSSRule, number>();
    const byElement = elements.map((element) => {
      if (typeof element === "number") return [];
      const set = new Map<number, Set<number>>();
      for (const rule of InspectorUtils.getMatchingCSSRules(element)) {
        const style = (rule as CSSRule & { style?: CSSStyleDeclaration }).style;
        if (!style) continue;
        let chain = chains.get(rule);
        if (chain === undefined) {
          const around = chainOf(rule);
          chain = internIn(conditions, conditionIndex, around, JSON.stringify(around));
          chains.set(rule, chain);
        }
        const indices = set.get(chain) ?? new Set<number>();
        set.set(chain, indices);
        for (let i = 0; i < style.length; i++) {
          const name = style.item(i);
          if (!name.startsWith("--")) indices.add(internIn(names, nameIndex, name, name));
        }
      }
      return [...set].map(([chain, indices]) => [chain, [...indices]] as const);
    });
    return { conditions, names, elements: byElement };
  };

  const start = Date.now();
  let previous: Snapshot | undefined;
  let previousText = "";
  let identical = 1;
  let taken = 0;
  // How long each snapshot took to take, without the wait between them.
  const snapshotMs: number[] = [];
  let lastChange: string[] = [];
  let lastChangeAt = 0;
  while (Date.now() - start < budgetMs) {
    const before = Date.now();
    const capture = snapshot();
    snapshotMs.push(Date.now() - before);
    const text = JSON.stringify(capture);
    taken += 1;
    identical = text === previousText ? identical + 1 : 1;
    if (identical >= repeats) {
      const afterMs = Date.now() - start;
      return {
        ...capture,
        settled: { afterMs, snapshots: taken, snapshotMs, lastChange: lastChange.slice(0, 5) },
        ...(recordDeclared ? { declared: declaredOn(nodes) } : {}),
      };
    }
    if (previous && identical === 1) {
      lastChange = whatChanged(previous, capture);
      lastChangeAt = Date.now() - start;
    }
    previous = capture;
    previousText = text;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  const changes = `${lastChange.slice(0, 5).join("; ")}${lastChange.length > 5 ? ` and ${lastChange.length - 5} more` : ""}`;
  throw new Error(
    `The browser UI did not settle within ${budgetMs} ms: ${taken} snapshots, the last ${identical} alike, taking ${snapshotMs.join(", ")} ms; the last change, by ${lastChangeAt} ms: ${changes || "none"}.`,
  );
}
