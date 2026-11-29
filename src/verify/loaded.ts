// Whether Firefox took the restore's stylesheet as it was written. Firefox
// drops a rule it cannot read, such as one with an undeclared namespace
// prefix, without a word, and the UI that the rule was for may not be on
// screen in any captured state.

import postcss, { type Container } from "postcss";

// At-rules that hold rules, and so declarations of properties. Others, such
// as `@property` and `@keyframes`, hold descriptors or keyframes.
const HOLDING_RULES = new Set([
  "media",
  "supports",
  "container",
  "layer",
  "starting-style",
  "-moz-document",
]);

/**
 * For each longhand property, how many blocks of declarations in a
 * stylesheet declare it. A block is what a rule declares up to its first
 * nested rule, or between two nested rules, or after the last.
 */
export type DeclarationCounts = Readonly<Record<string, number>>;

// Provided by Firefox to scripts that run in the browser UI.
declare const InspectorUtils: {
  getAllStyleSheets(document: Document, documentOnly: boolean): CSSStyleSheet[];
};

/**
 * Counts, for each property, the rules of the profile's userChrome.css that
 * declare it, as Firefox has parsed the stylesheet; null if it has loaded
 * none. Runs inside Firefox.
 */
export function loadedUserChrome(): DeclarationCounts | null {
  const sheets = InspectorUtils.getAllStyleSheets(document, false).filter((sheet) =>
    (sheet.href ?? "").endsWith("/chrome/userChrome.css"),
  );
  if (sheets.length === 0) return null;
  const counts: Record<string, number> = {};
  const walk = (rules: CSSRuleList) => {
    for (const rule of rules) {
      const { style, cssRules } = rule as CSSRule & {
        style?: CSSStyleDeclaration;
        cssRules?: CSSRuleList;
      };
      // Only style rules hold declarations of properties. What a rule declares
      // after a nested rule, or inside a nested at-rule, is a rule of its own kind.
      if (style && ["CSSStyleRule", "CSSNestedDeclarations"].includes(rule.constructor.name)) {
        for (let i = 0; i < style.length; i++) {
          const name = style.item(i);
          counts[name] = (counts[name] ?? 0) + 1;
        }
      }
      const holdsRules = !["CSSKeyframesRule", "CSSFontFeatureValuesRule"].includes(
        rule.constructor.name,
      );
      if (cssRules && holdsRules) walk(cssRules);
    }
  };
  for (const sheet of sheets) walk(sheet.cssRules);
  return counts;
}

/**
 * Returns what Firefox did not take from the stylesheet as written; nothing
 * if it took all of it. `longhands` gives, for every property name, the
 * longhand properties that a declaration of it sets.
 */
export function checkLoaded(
  css: string,
  loaded: DeclarationCounts | null,
  longhands: Readonly<Record<string, readonly string[]>>,
): string[] {
  if (loaded === null) return ["Firefox has not loaded the restore's stylesheet."];
  const written: Record<string, number> = {};
  // Firefox lists a property once for a block, however often the block declares it.
  let block = new Set<string>();
  const endBlock = () => {
    for (const name of block) written[name] = (written[name] ?? 0) + 1;
    block = new Set();
  };
  const walk = (container: Container) => {
    for (const node of container.nodes ?? []) {
      if (node.type === "decl") {
        const prop = node.prop.startsWith("--") ? node.prop : node.prop.toLowerCase();
        for (const name of longhands[prop] ?? [prop]) block.add(name);
      } else if (node.type !== "comment") {
        endBlock();
        if (node.type === "rule" || HOLDING_RULES.has(node.name)) walk(node);
        endBlock();
      }
    }
    endBlock();
  };
  walk(postcss.parse(css));
  const names = [...new Set([...Object.keys(written), ...Object.keys(loaded)])].sort();
  const off = names.filter((name) => (written[name] ?? 0) !== (loaded[name] ?? 0));
  if (off.length === 0) return [];
  const shown = off
    .slice(0, 5)
    .map((name) => `${name} (${written[name] ?? 0} written, ${loaded[name] ?? 0} loaded)`);
  return [
    `Firefox did not take the stylesheet as written for ${off.length} properties: ${shown.join(", ")}.`,
  ];
}
