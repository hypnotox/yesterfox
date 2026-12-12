/** Geometry and computed style of every element of the browser UI, in one state. */
export interface Capture {
  readonly firefox: { readonly version: string; readonly buildId: string; readonly os: string };
  /** What the browser reports about its own state, to check against what was asked for. */
  readonly state: {
    readonly novaEnabled: boolean;
    readonly density: string;
    readonly darkScheme: boolean;
    /**
     * The value on the root element of every name of `MARKER_NAMES`: the
     * markers of what the browser has loaded of the restore, and empty for
     * the others.
     */
    readonly markers: Readonly<Record<string, string>>;
    /** The id of the theme the window shows, as Firefox states it on the root element. */
    readonly theme: string;
    readonly width: number;
    readonly height: number;
  };
  /**
   * Names of the CSS properties recorded for every element: every standard
   * property except logical aliases such as `block-size`, whose values the
   * physical properties already carry, sorted, and then any custom
   * properties the capture was asked to record as well.
   */
  readonly properties: readonly string[];
  /** For each entry of `properties`, whether an element inherits it from its parent by default. */
  readonly inherited: readonly boolean[];
  /** Every distinct property value; elements refer to values by index. */
  readonly values: readonly string[];
  /**
   * Every element, and every `::before` and `::after` pseudo-element whose
   * `content` is not `none`, right after its element.
   */
  readonly elements: readonly CapturedElement[];
  /**
   * How long the window took to settle, how many snapshots that was, how
   * long taking each of them took, and the first few things that changed
   * between the last two that differ.
   */
  readonly settled: {
    readonly afterMs: number;
    readonly snapshots: number;
    readonly snapshotMs: readonly number[];
    readonly lastChange: readonly string[];
  };
}

export interface CapturedElement {
  /**
   * Identifies the element across captures: the nearest ancestor with an id
   * that is unique in its tree and that Firefox does not count up, then a
   * path of tag names and positions.
   * `>>` steps into a shadow tree. A pseudo-element's key is its element's
   * followed by `::before` or `::after`. Unique within a capture.
   */
  readonly key: string;
  /**
   * Index in `values` of what tells this element apart from others in its
   * place, for pairing elements of two builds: its tag name, then the first
   * of `href`, `src`, `data-l10n-id`, `anonid`, `part` and `name` that it has
   * with a value, as in `link[href=chrome://global/skin/global.css]`. Only
   * the tag name if it has none of them; never a class or a state attribute.
   * A pseudo-element's is `::before` or `::after`.
   */
  readonly hint: number;
  /**
   * Index in `elements` of the element this one inherits from; -1 for the
   * root. A pseudo-element inherits from its element.
   */
  readonly parent: number;
  /**
   * x, y, width, height of the bounding box, in CSS pixels. Empty for a
   * pseudo-element, whose box a capture does not read.
   */
  readonly box: readonly [number, number, number, number] | readonly [];
  /** For each entry of `properties`, the index of its computed value in `values`. */
  readonly style: readonly number[];
  /**
   * Whether the element, or one that it is inside of, matches the selector
   * the capture was asked to mark. Being inside includes being in the shadow
   * tree of such an element; a pseudo-element is inside its element.
   */
  readonly marked: boolean;
  /**
   * Set by a comparison across builds, never by a capture: the target's
   * element is a wrapper keyed as the reference build's element it wraps
   * (`rekeyWrapped`).
   */
  readonly wrapper?: true;
}

/** The names under which the four numbers of `box` appear in comparisons. */
export const BOX_NAMES = ["box.x", "box.y", "box.width", "box.height"] as const;
