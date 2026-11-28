import { BOX_NAMES, type Capture } from "../capture/model.ts";

/** One measurement of one element that is not the same in both captures. */
export interface Difference {
  /** The element's key. */
  readonly key: string;
  /** A CSS property name, or one of the box names such as `box.height`. */
  readonly name: string;
  readonly a: string;
  readonly b: string;
}

export interface Comparison {
  /** Keys of elements that only one of the captures contains. */
  readonly elementsOnlyInA: readonly string[];
  readonly elementsOnlyInB: readonly string[];
  /** Properties that only one of the captures recorded, and so were not compared. */
  readonly propertiesOnlyInA: readonly string[];
  readonly propertiesOnlyInB: readonly string[];
  readonly differences: readonly Difference[];
}

/**
 * Lists how two captures differ. Elements are matched by key, and properties
 * by name; what only one capture has is listed and not compared.
 */
export function compareCaptures(a: Capture, b: Capture): Comparison {
  const indexInB = new Map(b.properties.map((name, index) => [name, index]));
  const common = a.properties.flatMap((name, inA) => {
    const inB = indexInB.get(name);
    return inB === undefined ? [] : [{ name, inA, inB }];
  });
  const namesInA = new Set(a.properties);
  const elementsOfB = new Map(b.elements.map((element) => [element.key, element]));

  const elementsOnlyInA: string[] = [];
  const differences: Difference[] = [];
  for (const inA of a.elements) {
    const inB = elementsOfB.get(inA.key);
    if (!inB) {
      elementsOnlyInA.push(inA.key);
      continue;
    }
    elementsOfB.delete(inA.key);
    BOX_NAMES.forEach((name, i) => {
      if (inA.box[i] !== inB.box[i]) {
        differences.push({ key: inA.key, name, a: String(inA.box[i]), b: String(inB.box[i]) });
      }
    });
    for (const property of common) {
      const valueA = a.values[inA.style[property.inA] as number] as string;
      const valueB = b.values[inB.style[property.inB] as number] as string;
      if (valueA !== valueB) {
        differences.push({ key: inA.key, name: property.name, a: valueA, b: valueB });
      }
    }
  }
  return {
    elementsOnlyInA,
    elementsOnlyInB: [...elementsOfB.keys()],
    propertiesOnlyInA: a.properties.filter((name) => !indexInB.has(name)),
    propertiesOnlyInB: b.properties.filter((name) => !namesInA.has(name)),
    differences,
  };
}

/** Whether the two captures recorded the same elements and properties with the same values. */
export function isEmpty(comparison: Comparison): boolean {
  return Object.values(comparison).every((list) => list.length === 0);
}

/**
 * Leaves out differences that merely follow from another one, so that one
 * changed colour on the root does not count once for every element below it:
 *
 * - those in an inherited property whose two values are the same as on the
 *   element it inherits from, and
 * - those whose two values are the same as the element's own `color`
 *   difference, as border and outline colours are unless something sets them.
 *
 * This is for counting and reading; a gate compares every difference. `a` is
 * the first capture of the comparison.
 */
export function ownDifferences(comparison: Comparison, a: Capture): Difference[] {
  const inherited = new Set(a.properties.filter((_, index) => a.inherited[index]));
  const parentKey = new Map(
    a.elements.map((element) => [element.key, a.elements[element.parent]?.key]),
  );
  const id = (key: string, name: string, d: Difference) => `${key}\n${name}\n${d.a}\n${d.b}`;
  const all = new Set(comparison.differences.map((d) => id(d.key, d.name, d)));
  return comparison.differences.filter((d) => {
    const parent = parentKey.get(d.key);
    const isInherited =
      inherited.has(d.name) && parent !== undefined && all.has(id(parent, d.name, d));
    const followsTextColour = d.name !== "color" && all.has(id(d.key, "color", d));
    return !isInherited && !followsTextColour;
  });
}

/** How many elements a list of differences touches. */
export function countElements(differences: readonly Difference[]): number {
  return new Set(differences.map((d) => d.key)).size;
}
