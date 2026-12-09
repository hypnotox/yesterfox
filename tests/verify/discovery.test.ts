import { describe, expect, it } from "vitest";
import { discover, type SheetsRead } from "../../src/verify/discovery.ts";
import { occurrencesOf } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';

/** One build's window with one document sheet, holding the given kinds of element. */
const build = (css: string, elementKinds: string[] = []): SheetsRead => ({
  occurrences: occurrencesOf({ document: ["browser.css"], texts: { "browser.css": css } }),
  elementKinds,
  unprobedHosts: [],
});

describe("discover", () => {
  it("lists a Nova rule that only the target has, and not one that the restore undoes", () => {
    const reference = build(`
      #sidebar-box { color: black; }
      @media ${NOVA} { #sidebar-box { color: blue; } }
    `);
    const target = build(`
      #sidebar-box { color: black; }
      @media ${NOVA} {
        #sidebar-box { color: blue; }
        #sidebar-box[hidden] { padding-inline-start: 0; }
      }
    `);
    expect(discover(reference, target).novaRules).toEqual([
      {
        sheet: "chrome://test/skin/browser.css",
        selector: "#sidebar-box[hidden]",
        property: "padding-inline-start",
        value: "0",
        conditions: [`@media ${NOVA}`],
        reference: { nova: [], proton: [] },
        restoreReaches: false,
      },
    ]);
  });

  it("lists a Nova rule whose value the target changed, as one the restore still reaches", () => {
    const reference = build(`@media ${NOVA} { :host, :root { --gap: 0; } }`);
    const target = build(`@media ${NOVA} { :host, :root { --gap: 2px; } }`);
    expect(discover(reference, target).novaRules).toMatchObject([
      { property: "--gap", value: "2px", reference: { nova: ["0"] }, restoreReaches: true },
    ]);
  });

  it("leaves out what holds only without Nova in the target, which cannot apply there", () => {
    const target = build(`@media not ${NOVA} { .a { color: red; } }`);
    expect(discover(build(""), target).novaRules).toEqual([]);
  });

  it("lists a declaration moved out of its pref block, and one changed beside Nova's", () => {
    const reference = build(`
      :root { --tab: 1px; --tab-invert: 2px; --other: 3px; }
      @media ${NOVA} { :root { --tab: 5px; } }
      .elsewhere { width: 4px; }
    `);
    const target = build(`
      :root { --tab: 5px; --tab-invert: 6px; --other: 3px; }
      .elsewhere { width: 8px; }
    `);
    expect(discover(reference, target).outOfPrefBlock).toEqual([
      {
        sheet: "chrome://test/skin/browser.css",
        selector: ":root",
        property: "--tab",
        value: "5px",
        conditions: [],
        reference: { nova: ["5px"], proton: ["1px"] },
        restoreReaches: true,
      },
      {
        sheet: "chrome://test/skin/browser.css",
        selector: ":root",
        property: "--tab-invert",
        value: "6px",
        conditions: [],
        reference: { nova: [], proton: ["2px"] },
        restoreReaches: false,
      },
    ]);
  });

  it("lists a kind of element that the restore's selectors name and the target lacks", () => {
    const reference = build(
      `@media ${NOVA} { .panel > split-view-footer, :is(box) { margin: 0; } } .x { color: red; }`,
      ["box", "split-view-footer"],
    );
    const target = build("", ["address-footer", "box"]);
    expect(discover(reference, target).kindsGone).toEqual([
      { kind: "split-view-footer", selectors: [".panel > split-view-footer, :is(box)"] },
    ]);
  });

  it("does not count a kind as gone when the target has it but could not read its tree", () => {
    const reference = build(`@media ${NOVA} { sidebar-main { margin: 0; } }`, ["sidebar-main"]);
    const target = { ...build(""), unprobedHosts: ["sidebar-main"] };
    expect(discover(reference, target).kindsGone).toEqual([]);
  });
});
