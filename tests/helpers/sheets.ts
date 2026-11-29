import postcss from "postcss";
import {
  type SheetOccurrence,
  type SheetProbe,
  sheetOccurrences,
} from "../../src/generate/sheets.ts";

const BASE = "chrome://test/skin/";

/** Lays out sheets given by short name, as a probe of a browser would report them. */
export function occurrencesOf(spec: {
  document?: string[];
  shadow?: Record<string, string[]>;
  texts: Record<string, string>;
}): SheetOccurrence[] {
  const url = (name: string) => `${BASE}${name}`;
  const probe: SheetProbe = {
    documentUrl: "chrome://test/content/window.xhtml",
    document: (spec.document ?? []).map(url),
    shadow: Object.fromEntries(
      Object.entries(spec.shadow ?? {}).map(([host, names]) => [host, [names.map(url)]]),
    ),
    texts: Object.fromEntries(Object.entries(spec.texts).map(([name, text]) => [url(name), text])),
  };
  return sheetOccurrences(probe);
}

export const nameOf = (occurrence: SheetOccurrence) => occurrence.url.slice(BASE.length);

export interface FlatDeclaration {
  layer: string | undefined;
  media: string[];
  selector: string;
  prop: string;
  value: string;
  important: boolean;
}

/** Every declaration of a stylesheet with what surrounds it, for assertions that do not depend on formatting. */
export function declarationsOf(css: string): FlatDeclaration[] {
  const found: FlatDeclaration[] = [];
  postcss.parse(css).walkDecls((declaration) => {
    const flat: FlatDeclaration = {
      layer: undefined,
      media: [],
      selector: "",
      prop: declaration.prop,
      value: declaration.value,
      important: declaration.important === true,
    };
    const selectors: string[] = [];
    for (
      let node = declaration.parent;
      node && node.type !== "root";
      node = node.parent as typeof node
    ) {
      if (node.type === "rule") selectors.unshift((node as postcss.Rule).selector);
      else if ((node as postcss.AtRule).name === "layer")
        flat.layer = (node as postcss.AtRule).params;
      else if ((node as postcss.AtRule).name === "media")
        flat.media.unshift((node as postcss.AtRule).params);
    }
    flat.selector = selectors.join(" ");
    found.push(flat);
  });
  return found;
}
