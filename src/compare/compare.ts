import type { Capture } from "../capture/snapshot.ts";

type Rect = readonly [number, number, number, number];

/** One element that both captures contain and that is not the same in both. */
export interface ElementDifference {
  readonly key: string;
  /** Present when the bounding boxes differ. */
  readonly rect?: { readonly a: Rect; readonly b: Rect };
  /** Computed property values that differ, by property name. */
  readonly properties: Readonly<Record<string, { readonly a: string; readonly b: string }>>;
}

export interface Comparison {
  /** Keys of elements only the first capture contains. */
  readonly onlyInA: readonly string[];
  /** Keys of elements only the second capture contains. */
  readonly onlyInB: readonly string[];
  readonly differences: readonly ElementDifference[];
}

/**
 * Lists how two captures differ. Elements are matched by key. Only properties
 * that both captures recorded are compared, so that captures of different
 * Firefox versions do not differ merely because one knows more properties.
 */
export function compareCaptures(a: Capture, b: Capture): Comparison {
  const indexInB = new Map(b.properties.map((name, index) => [name, index]));
  const common = a.properties.flatMap((name, inA) => {
    const inB = indexInB.get(name);
    return inB === undefined ? [] : [{ name, inA, inB }];
  });
  const elementsOfB = new Map(b.elements.map((element) => [element.key, element]));

  const onlyInA: string[] = [];
  const differences: ElementDifference[] = [];
  for (const inA of a.elements) {
    const inB = elementsOfB.get(inA.key);
    if (!inB) {
      onlyInA.push(inA.key);
      continue;
    }
    elementsOfB.delete(inA.key);

    const properties: Record<string, { a: string; b: string }> = {};
    for (const property of common) {
      const valueA = a.values[inA.style[property.inA] as number] as string;
      const valueB = b.values[inB.style[property.inB] as number] as string;
      if (valueA !== valueB) properties[property.name] = { a: valueA, b: valueB };
    }
    const rectDiffers = inA.rect.some((n, i) => n !== inB.rect[i]);
    if (rectDiffers || Object.keys(properties).length > 0) {
      differences.push({
        key: inA.key,
        ...(rectDiffers ? { rect: { a: inA.rect, b: inB.rect } } : {}),
        properties,
      });
    }
  }
  return { onlyInA, onlyInB: [...elementsOfB.keys()], differences };
}

export function isEmpty(comparison: Comparison): boolean {
  return (
    comparison.onlyInA.length === 0 &&
    comparison.onlyInB.length === 0 &&
    comparison.differences.length === 0
  );
}
