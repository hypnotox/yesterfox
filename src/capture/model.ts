/** Geometry and computed style of every element of the browser UI, in one state. */
export interface Capture {
  readonly firefox: { readonly version: string; readonly buildId: string; readonly os: string };
  /** What the browser reports about its own state, to check against what was asked for. */
  readonly state: {
    readonly novaEnabled: boolean;
    readonly density: string;
    readonly darkScheme: boolean;
    /** The marker of the restore the browser has loaded; empty if it has loaded none. */
    readonly restoreMarker: string;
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
  /**
   * What the rules that apply to each element declare, and under which
   * conditions; recorded only when the capture is asked to, once the window
   * has settled. Rules for pseudo-elements are not seen: a pseudo-element
   * has none here.
   */
  readonly declared?: {
    /**
     * Every distinct chain of conditions that such a rule stands under,
     * outermost first: the conditions of the `@import` rules that lead to its
     * sheet, then the at-rules around it, such as `@media`, `@supports` and
     * `@container`, each named without its `@`.
     */
    readonly conditions: readonly (readonly Condition[])[];
    /**
     * Every distinct standard property that such a rule sets, as the rule's
     * style lists them: longhands, logical ones included.
     */
    readonly names: readonly string[];
    /**
     * For each entry of `elements`, in its order: for each chain of
     * conditions, its index in `conditions` and the indices in `names` of
     * what the rules under it set on the element.
     */
    readonly elements: readonly (readonly (readonly [number, readonly number[]])[])[];
  };
}

/** An at-rule that a rule stands under, as in `{ name: "media", params: "(prefers-contrast)" }`. */
export interface Condition {
  readonly name: string;
  readonly params: string;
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
}

/** The names under which the four numbers of `box` appear in comparisons. */
export const BOX_NAMES = ["box.x", "box.y", "box.width", "box.height"] as const;
