// The part of a capture that runs inside Firefox, in the browser window.

/** Geometry and computed style of every element of the browser UI, in one state. */
export interface Capture {
  readonly firefox: { readonly version: string; readonly buildId: string; readonly os: string };
  /** What the browser reports about its own state, to check against what was asked for. */
  readonly state: {
    readonly novaEnabled: boolean;
    readonly density: string;
    readonly darkScheme: boolean;
    readonly width: number;
    readonly height: number;
  };
  /** Names of the standard CSS properties recorded for every element, sorted. */
  readonly properties: readonly string[];
  /** Every distinct property value; elements refer to values by index. */
  readonly values: readonly string[];
  readonly elements: readonly CapturedElement[];
}

export interface CapturedElement {
  /**
   * Identifies the element across captures: the nearest ancestor with an id
   * that is unique in its tree, then a path of tag names and positions.
   * `>>` steps into a shadow tree.
   */
  readonly key: string;
  /** x, y, width, height of the bounding box, in CSS pixels. */
  readonly rect: readonly [number, number, number, number];
  /** For each entry of `properties`, the index of its computed value in `values`. */
  readonly style: readonly number[];
}

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  appinfo: { version: string; appBuildID: string; OS: string };
};

/**
 * Snapshots the window repeatedly and returns once `repeats` consecutive
 * snapshots, `intervalMs` apart, are identical. Runs inside Firefox: only its
 * source is sent, so it must not use anything else from this module.
 */
export async function snapshotWhenStable(intervalMs: number, repeats: number): Promise<Capture> {
  const snapshot = (): Capture => {
    const rootStyle = getComputedStyle(document.documentElement);
    const properties: string[] = [];
    for (let i = 0; i < rootStyle.length; i++) {
      const name = rootStyle.item(i);
      if (!name.startsWith("--")) properties.push(name);
    }
    properties.sort();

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

    const elements: CapturedElement[] = [];
    // `treeKey` prefixes every key of one tree; `parentKey` is the key of `parent`.
    const walk = (
      parent: ParentNode,
      parentKey: string,
      treeKey: string,
      ids: Map<string, number>,
    ) => {
      const position = new Map<string, number>();
      for (const element of parent.children) {
        const nth = (position.get(element.localName) ?? 0) + 1;
        position.set(element.localName, nth);
        const key =
          element.id && ids.get(element.id) === 1
            ? `${treeKey}#${element.id}`
            : `${parentKey}/${element.localName}:${nth}`;
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        elements.push({
          key,
          rect: [round(box.x), round(box.y), round(box.width), round(box.height)],
          style: properties.map((name) => intern(style.getPropertyValue(name))),
        });
        const shadow = (element as Element & { openOrClosedShadowRoot?: ShadowRoot | null })
          .openOrClosedShadowRoot;
        if (shadow) walkTree(shadow, `${key}>>`);
        walk(element, key, treeKey, ids);
      }
    };
    const walkTree = (tree: Document | ShadowRoot, treeKey: string) => {
      const ids = new Map<string, number>();
      for (const element of tree.querySelectorAll("[id]")) {
        ids.set(element.id, (ids.get(element.id) ?? 0) + 1);
      }
      walk(tree, treeKey, treeKey, ids);
    };
    walkTree(document, "");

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
        width: innerWidth,
        height: innerHeight,
      },
      properties,
      values,
      elements,
    };
  };

  let previous = "";
  let identical = 1;
  for (let attempt = 0; attempt < 60; attempt++) {
    const capture = snapshot();
    const text = JSON.stringify(capture);
    identical = text === previous ? identical + 1 : 1;
    if (identical >= repeats) return capture;
    previous = text;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error("The browser UI did not settle.");
}
