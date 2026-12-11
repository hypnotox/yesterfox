import type { Capture } from "../../src/capture/model.ts";
import { MARKER_NAMES } from "../../src/restore/restore.ts";

type Box = [number, number, number, number];

// A pseudo-element's key: its element's key and `::before` or `::after`.
const PSEUDO_ELEMENT = /::(?:before|after)$/;

export interface ElementSpec {
  /** By default 10 by 10 pixels, and none for a pseudo-element. */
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
   * as for an element without any of the attributes a hint names, and
   * `::before` or `::after` for a pseudo-element.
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
      markers: Object.fromEntries(MARKER_NAMES.map((name) => [name, ""])),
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
      hint: intern(
        spec.hints?.[key] ??
          PSEUDO_ELEMENT.exec(key)?.[0] ??
          /\/([^/#>]+):\d+$/.exec(key)?.[1] ??
          "element",
      ),
      parent: element.parent ? keys.indexOf(element.parent) : -1,
      box: element.box ?? (PSEUDO_ELEMENT.test(key) ? [] : [0, 0, 10, 10]),
      style: properties.map((name) => intern(element.style?.[name] ?? "")),
      marked: element.marked ?? false,
    })),
  };
}
