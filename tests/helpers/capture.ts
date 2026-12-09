import type { Capture } from "../../src/capture/model.ts";

type Box = [number, number, number, number];

export interface ElementSpec {
  box?: Box;
  /** Key of the element this one inherits from. */
  parent?: string;
  style?: Record<string, string>;
  marked?: boolean;
}

export interface CaptureSpec {
  properties?: string[];
  /** Names of the properties that are inherited. */
  inherited?: string[];
  version?: string;
  width?: number;
  /**
   * The hint of each element by key. By default the tag of a positional key,
   * as for an element without any of the attributes a hint names.
   */
  hints?: Record<string, string>;
}

/** Builds a capture from readable element descriptions, keyed by element key. */
export function makeCapture(
  elements: Record<string, ElementSpec>,
  spec: CaptureSpec = {},
): Capture {
  const properties =
    spec.properties ??
    [...new Set(Object.values(elements).flatMap((e) => Object.keys(e.style ?? {})))].sort();
  const keys = Object.keys(elements);
  const values: string[] = [];
  const intern = (value: string) => {
    if (!values.includes(value)) values.push(value);
    return values.indexOf(value);
  };
  return {
    firefox: { version: spec.version ?? "161.0", buildId: "1", os: "Linux" },
    state: {
      novaEnabled: false,
      density: "normal",
      darkScheme: false,
      restoreMarker: "",
      theme: "default-theme@mozilla.org",
      width: spec.width ?? 1280,
      height: 800,
    },
    properties,
    inherited: properties.map((name) => (spec.inherited ?? []).includes(name)),
    values,
    settled: { afterMs: 0, snapshots: 3, snapshotMs: [0, 0, 0], lastChange: [] },
    elements: Object.entries(elements).map(([key, element]) => ({
      key,
      hint: intern(spec.hints?.[key] ?? /\/([^/#>]+):\d+$/.exec(key)?.[1] ?? "element"),
      parent: element.parent ? keys.indexOf(element.parent) : -1,
      box: element.box ?? [0, 0, 10, 10],
      style: properties.map((name) => intern(element.style?.[name] ?? "")),
      marked: element.marked ?? false,
    })),
  };
}
