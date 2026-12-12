import postcss from "postcss";
import { type Builds, readBuilds } from "../../src/generate/align.ts";
import {
  type SheetOccurrence,
  type SheetProbe,
  sheetOccurrences,
} from "../../src/generate/sheets.ts";

const BASE = "chrome://test/skin/";

/** Sheets given by short name, as a probe of a browser would report them. */
export interface SheetSpec {
  document?: string[];
  shadow?: Record<string, string[]>;
  texts: Record<string, string>;
}

/** A probe of a browser that loads the given sheets, with what the engine says given too. */
export function probeOf(spec: SheetSpec, facts: Partial<SheetProbe> = {}): SheetProbe {
  const url = (name: string) => `${BASE}${name}`;
  return {
    documentUrl: "chrome://test/content/window.xhtml",
    document: (spec.document ?? []).map(url),
    shadow: Object.fromEntries(
      Object.entries(spec.shadow ?? {}).map(([host, names]) => [host, [names.map(url)]]),
    ),
    texts: Object.fromEntries(Object.entries(spec.texts).map(([name, text]) => [url(name), text])),
    elementKinds: [],
    unprobedHosts: [],
    longhands: {},
    reservedColors: [],
    ...facts,
  };
}

/** Lays out sheets given by short name, as a probe of a browser would report them. */
export function occurrencesOf(spec: SheetSpec): SheetOccurrence[] {
  return sheetOccurrences(probeOf(spec));
}

/**
 * Reads a reference build and a target that load the given sheets, each
 * knowing the given longhands, and lines them up. Without a target the
 * reference build is lined up with itself, which keeps what holds only with
 * Nova as the target's to undo and what holds only with Proton as Proton's
 * to state again.
 */
export function buildsOf(
  reference: SheetSpec,
  target: SheetSpec = reference,
  options: {
    longhands?: SheetProbe["longhands"];
    urlAliases?: ReadonlyMap<string, string>;
    /** By `subjectKey`, the subjects of the target's own declarations that Proton's window has. */
    protonHas?: ReadonlySet<string>;
  } = {},
): Builds {
  const facts = { longhands: options.longhands ?? {} };
  return readBuilds(
    probeOf(reference, facts),
    probeOf(target, facts),
    options.urlAliases ?? new Map(),
    options.protonHas ?? new Set(),
  );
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

export interface NestedDeclaration {
  layer: string | undefined;
  /** The conditions around the rule, outermost first, such as `@media (prefers-contrast)`. */
  conditions: string[];
  /** The selector of the rule that the declaration's own rule is nested in. */
  among: string;
  selector: string;
  prop: string;
  value: string;
}

/** Every declaration of rules that are nested in a rule saying which elements they are for. */
export function nestedDeclarationsOf(css: string): NestedDeclaration[] {
  const found: NestedDeclaration[] = [];
  postcss.parse(css).walkDecls((declaration) => {
    const flat: NestedDeclaration = {
      layer: undefined,
      conditions: [],
      among: "",
      selector: "",
      prop: declaration.prop,
      value: declaration.value + (declaration.important ? " !important" : ""),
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
      else if ((node as postcss.AtRule).name !== "-moz-document")
        flat.conditions.unshift(
          `@${(node as postcss.AtRule).name} ${(node as postcss.AtRule).params}`.trim(),
        );
    }
    [flat.among, flat.selector] = [selectors[0] ?? "", selectors[1] ?? ""];
    found.push(flat);
  });
  return found;
}
