// Whether Firefox took the restore's stylesheet as it was written. Firefox
// drops a rule it cannot read, such as one with an undeclared namespace
// prefix, without a word, and the UI that the rule was for may not be on
// screen in any captured state.

import postcss from "postcss";

/** For each custom property, how many declarations of it a stylesheet holds. */
export type TokenCounts = Readonly<Record<string, number>>;

// Provided by Firefox to scripts that run in the browser UI.
declare const InspectorUtils: {
  getAllStyleSheets(document: Document, documentOnly: boolean): CSSStyleSheet[];
};

/**
 * Counts the custom property declarations of the profile's userChrome.css as
 * Firefox has parsed it; null if it has loaded none. Runs inside Firefox.
 */
export function loadedUserChrome(): TokenCounts | null {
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
      for (let i = 0; i < (style?.length ?? 0); i++) {
        const name = style?.item(i) ?? "";
        if (name.startsWith("--")) counts[name] = (counts[name] ?? 0) + 1;
      }
      if (cssRules) walk(cssRules);
    }
  };
  for (const sheet of sheets) walk(sheet.cssRules);
  return counts;
}

/** Returns what Firefox did not take from the stylesheet as written; nothing if it took all of it. */
export function checkLoaded(css: string, loaded: TokenCounts | null): string[] {
  if (loaded === null) return ["Firefox has not loaded the restore's stylesheet."];
  const written: Record<string, number> = {};
  postcss.parse(css).walkDecls((declaration) => {
    if (declaration.prop.startsWith("--"))
      written[declaration.prop] = (written[declaration.prop] ?? 0) + 1;
  });
  const names = [...new Set([...Object.keys(written), ...Object.keys(loaded)])].sort();
  const off = names.filter((name) => (written[name] ?? 0) !== (loaded[name] ?? 0));
  if (off.length === 0) return [];
  const shown = off
    .slice(0, 5)
    .map((name) => `${name} (${written[name] ?? 0} written, ${loaded[name] ?? 0} loaded)`);
  return [
    `Firefox did not take the stylesheet as written for ${off.length} tokens: ${shown.join(", ")}.`,
  ];
}
