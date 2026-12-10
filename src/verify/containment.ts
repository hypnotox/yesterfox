// R7 of the restore in parts (the design of the area parts in
// docs/decisions/selectable-parts.md): in a browser with every part joined,
// each rule of an area's part matches only elements of that area. Firefox
// says which rules of the user stylesheet match each element, and the line
// a rule starts on says which part's body holds it. This bounds what the
// comparisons of captures cannot see: a rule that leaks into another area
// and sets there only what that area's layout would follow anyway.

import type { Capture } from "../capture/model.ts";
import type { MarionetteClient } from "../marionette/client.ts";
import type { ChromePartId } from "../restore/choices.ts";
import type { JoinedSelection } from "../restore/restore.ts";
import { type DeclarationCounts, loadedUserChrome } from "./loaded.ts";
import { areaLabels } from "./parts.ts";

/** The rules of the profile's `userChrome.css` that match each element of the window. */
export interface MatchedRules {
  /**
   * The key of every element and pseudo-element looked at, in order, keyed
   * as a capture keys them, so that they can be matched with a capture's.
   */
  readonly keys: readonly string[];
  /** For each element that rules of the sheet match, by key, the lines they start on, counted from 1. */
  readonly lines: Readonly<Record<string, readonly number[]>>;
  /**
   * Keys of elements whose rules could not be read, since Firefox refused to
   * list them. An element without a computed style, as in a closed popup, is
   * not among them: Firefox lists no rules for it, so it shows no match.
   */
  readonly unread: readonly string[];
}

// Provided by Firefox to scripts that run in the browser UI.
declare const InspectorUtils: {
  getMatchingCSSRules(element: Element, pseudo: string): CSSRule[];
  getRelativeRuleLine(rule: CSSRule): number;
};

/**
 * The layers of the markers (`MARKER_LOW` and `MARKER_HIGH` in
 * `src/restore/restore.ts`), whose rules name what is loaded on the root
 * element and style nothing. The static checks of the parts allow a body
 * these layers only for its own marker.
 */
export const MARKER_LAYERS: readonly string[] = ["yesterfox-marker-low", "yesterfox-marker-high"];

/**
 * Lists the rules of the profile's `userChrome.css` that match every
 * element and pseudo-element a capture records (`snapshotWhenStable` in
 * `src/capture/snapshot.ts`), found and keyed the same way, leaving out
 * rules inside the layers `skipLayers`. Runs inside Firefox: only its
 * source is sent, so it must not use anything else from this module.
 */
export function matchedRuleLines(skipLayers: string[]): MatchedRules {
  const isUserChrome = (rule: CSSRule) =>
    (rule.parentStyleSheet?.href ?? "").endsWith("/chrome/userChrome.css");
  const isSkipped = (rule: CSSRule) => {
    for (let parent = rule.parentRule; parent; parent = parent.parentRule) {
      const name = (parent as CSSRule & { name?: string }).name;
      if (parent.constructor.name === "CSSLayerBlockRule" && skipLayers.includes(name ?? "")) {
        return true;
      }
    }
    return false;
  };
  const keys: string[] = [];
  const lines: Record<string, number[]> = {};
  const unread: string[] = [];
  const read = (key: string, element: Element, pseudo: string) => {
    keys.push(key);
    let rules: CSSRule[];
    try {
      rules = [...InspectorUtils.getMatchingCSSRules(element, pseudo)];
    } catch {
      unread.push(key);
      return;
    }
    const found = new Set<number>();
    for (const rule of rules) {
      if (isUserChrome(rule) && !isSkipped(rule))
        found.add(InspectorUtils.getRelativeRuleLine(rule));
    }
    if (found.size > 0) lines[key] = [...found].sort((a, b) => a - b);
  };

  // Keys as `snapshotWhenStable` makes them; see there for why.
  const countedId = /^(?:urlbarView-row|aria-activedescendant-target)-\d+(?:-|$)/;
  const names = (id: string, ids: Map<string, number>) =>
    id !== "" && !countedId.test(id) && ids.get(id) === 1;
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
      const key = names(element.id, ids)
        ? `${treeKey}#${element.id}`
        : `${parentKey}/${element.localName}:${nth}`;
      read(key, element, "");
      for (const pseudo of ["::before", "::after"]) {
        const content = getComputedStyle(element, pseudo).getPropertyValue("content");
        if (content !== "none" && content !== "") read(`${key}${pseudo}`, element, pseudo);
      }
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
  return { keys, lines, unread };
}

/** What a browser with every part joined is asked once its window is captured. */
export interface JoinedAnswers {
  readonly rules: MatchedRules;
  /** What Firefox took of the joined sheet, for `checkLoaded`. */
  readonly loaded: DeclarationCounts | null;
}

/** The `after` of `captureWindow` for a browser with every part joined. */
export async function askJoined(client: MarionetteClient): Promise<JoinedAnswers> {
  return {
    rules: await client.executeScript(matchedRuleLines, [[...MARKER_LAYERS]]),
    loaded: await client.executeScript(loadedUserChrome, []),
  };
}

/** How the rules of the parts were found to match. */
export interface ContainmentReport {
  /** Elements and pseudo-elements looked at. */
  readonly elements: number;
  /** Those whose rules could not be read. */
  readonly unread: number;
  /** For each part, and the head, how many times one of its rules matches an element. */
  readonly matches: Readonly<Partial<Record<ChromePartId | "head", number>>>;
  /** Matches of an area's rule on an element of another area, or of none. */
  readonly outside: number;
  readonly first: readonly string[];
}

/**
 * R7: every rule of an area's body that matches an element of `capture`,
 * the capture of the window with every part joined, matches only elements
 * of that area, as the element reports it in that capture. The base and the
 * head may match any element. `ranges` are the lines of each part in the
 * joined sheet (`joinSelection`). Fails where the rules looked at are not
 * the capture's elements, the rules of an element could not be read, a matched
 * rule lies on no part's line, or no rule of an area matched at all, which
 * would measure nothing.
 */
export function assessContainment(
  capture: Capture,
  matched: MatchedRules,
  ranges: JoinedSelection["ranges"],
): { problems: string[]; report: ContainmentReport } {
  const report = {
    elements: matched.keys.length,
    unread: matched.unread.length,
    matches: {} as Partial<Record<ChromePartId | "head", number>>,
    outside: 0,
    first: [] as string[],
  };
  const captured = capture.elements.map((element) => element.key);
  if (captured.join("\n") !== matched.keys.join("\n")) {
    return {
      problems: [
        `R7: the elements whose rules were read are not those captured: ${captured.length} captured, ${matched.keys.length} read.`,
      ],
      report,
    };
  }

  const parts = Object.entries(ranges) as [ChromePartId | "head", readonly [number, number]][];
  const partOf = (line: number) =>
    parts.find(([, [first, last]]) => first <= line && line <= last)?.[0];
  const labels = areaLabels(capture);
  const nowhere: string[] = [];
  let areaMatches = 0;
  for (const [key, lines] of Object.entries(matched.lines)) {
    for (const line of lines) {
      const part = partOf(line);
      if (part === undefined) {
        nowhere.push(`${key} line ${line}`);
        continue;
      }
      report.matches[part] = (report.matches[part] ?? 0) + 1;
      if (part === "head" || part === "colours") continue;
      areaMatches++;
      const label = labels.get(key) ?? "";
      if (label !== part) {
        report.outside++;
        if (report.first.length < 10) {
          report.first.push(`${key} (${label || "no area"}) matched by line ${line} of ${part}`);
        }
      }
    }
  }

  const problems: string[] = [];
  if (matched.unread.length > 0) {
    problems.push(
      `R7: the rules of elements could not be read (${matched.unread.length}): ${matched.unread.slice(0, 3).join("; ")}.`,
    );
  }
  if (nowhere.length > 0) {
    problems.push(
      `R7: matched rules lie on no line of a part (${nowhere.length}): ${nowhere.slice(0, 3).join("; ")}.`,
    );
  }
  if (areaMatches === 0) {
    problems.push("R7: no rule of an area matched any element, so containment measured nothing.");
  }
  if (report.outside > 0) {
    problems.push(
      `R7: rules of an area match elements of another (${report.outside}): ${report.first.slice(0, 3).join("; ")}.`,
    );
  }
  return { problems, report };
}
