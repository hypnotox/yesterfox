// The part of a capture that runs inside Firefox, in the browser window.

import type { Capture, CapturedElement } from "./model.ts";

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  appinfo: { version: string; appBuildID: string; OS: string };
};
declare const InspectorUtils: { isInheritedProperty(document: Document, name: string): boolean };

/**
 * Snapshots the window repeatedly and returns once `repeats` consecutive
 * snapshots, `intervalMs` apart, are identical. Throws if that has not
 * happened within `budgetMs`. Runs inside Firefox: only its source is sent,
 * so it must not use anything else from this module.
 */
export async function snapshotWhenStable(
  intervalMs: number,
  repeats: number,
  budgetMs: number,
  markerProperty: string,
  alsoRecord: string[],
  mark: string,
): Promise<Capture> {
  const snapshot = (): Capture => {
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

    const nodes: Element[] = [];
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
        nodes.push(element);
        elements.push({
          key,
          box: [round(box.x), round(box.y), round(box.width), round(box.height)],
          style: properties.map((name) => intern(style.getPropertyValue(name))),
          marked,
        });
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
    const inheritsFrom = (node: Element): number => {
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
        width: innerWidth,
        height: innerHeight,
      },
      properties,
      inherited: properties.map((name) => InspectorUtils.isInheritedProperty(document, name)),
      values,
      elements: elements.map((element, index) => ({
        key: element.key,
        parent: inheritsFrom(nodes[index] as Element),
        box: element.box,
        style: element.style,
        marked: element.marked,
      })),
    };
  };

  const start = Date.now();
  let previous = "";
  let identical = 1;
  while (Date.now() - start < budgetMs) {
    const capture = snapshot();
    const text = JSON.stringify(capture);
    identical = text === previous ? identical + 1 : 1;
    if (identical >= repeats) return capture;
    previous = text;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`The browser UI did not settle within ${budgetMs} ms.`);
}
