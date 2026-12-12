import { describe, expect, it } from "vitest";
import { BLANK } from "../../src/capture/icons.ts";
import { leftAlone, sameWindow } from "../../src/verify/choices.ts";
import { type CaptureSpec, type ElementSpec, makeCapture } from "../helpers/capture.ts";

const nova = { "#nav-bar": { style: { height: "40px" } }, "#tabs": { style: { color: "red" } } };
const proton = { "#nav-bar": { style: { height: "32px" } }, "#tabs": { style: { color: "red" } } };
const capture = (elements: Record<string, ElementSpec>, spec: CaptureSpec = {}) =>
  makeCapture(elements, spec);
const whole = { target: capture(nova), restored: capture(proton) };

describe("sameWindow", () => {
  it("passes a window that is exactly the one expected", () => {
    expect(sameWindow(capture(proton), capture(proton), whole).problems).toEqual([]);
    expect(sameWindow(whole.target, capture(nova), whole).problems).toEqual([]);
  });

  it("fails on a value that differs", () => {
    const changed = capture({ ...proton, "#tabs": { style: { color: "blue" } } });
    const { problems, report } = sameWindow(capture(proton), changed, whole);
    expect(problems).toEqual([expect.stringMatching(/#tabs color: red \/ blue/)]);
    expect(report.differences).toBe(1);
  });

  it("fails on a box that differs", () => {
    const moved = capture({ ...proton, "#tabs": { style: { color: "red" }, box: [0, 2, 10, 10] } });
    expect(sameWindow(capture(proton), moved, whole).problems).toEqual([
      expect.stringMatching(/#tabs box.y: 0 \/ 2/),
    ]);
  });

  it("fails on an element removed or added", () => {
    const { "#tabs": _, ...without } = proton;
    expect(sameWindow(capture(proton), capture(without), whole).problems).toEqual([
      expect.stringMatching(/elements only the first has: #tabs/),
    ]);
    const added = capture({ ...proton, "#more": { style: { color: "red" } } });
    expect(sameWindow(capture(proton), added, whole).problems).toEqual([
      expect.stringMatching(/elements only the second has: #more/),
    ]);
  });

  it("fails on a property only one window recorded", () => {
    const more = capture(proton, { properties: ["color", "height", "width"] });
    expect(sameWindow(capture(proton), more, whole).problems).toEqual([
      expect.stringMatching(/properties only the second has: width/),
    ]);
  });

  it("fails on another window size", () => {
    expect(sameWindow(capture(proton), capture(proton, { width: 1000 }), whole).problems).toEqual([
      expect.stringMatching(/1000 by 800; the one expected is 1280 by 800/),
    ]);
  });

  it("fails where the whole restore changes nothing, which would measure nothing", () => {
    const vacuous = { target: capture(nova), restored: capture(nova) };
    expect(sameWindow(capture(nova), capture(nova), vacuous).problems).toEqual([
      expect.stringMatching(/changes nothing/),
    ]);
  });
});

describe("leftAlone", () => {
  const urls = ["chrome://a.svg", "chrome://b.svg"];
  const target = ["pixels:a", "pixels:b"];
  const none = new Set<string>();

  it("passes drawings that are exactly the target's", () => {
    const { problems, report } = leftAlone({ urls, target, restored: target, unsteady: none });
    expect(problems).toEqual([]);
    expect(report.urls).toBe(2);
  });

  it("fails on a drawing that differs, however little", () => {
    const restored = ["pixels:a", "pixels:B"];
    expect(leftAlone({ urls, target, restored, unsteady: none }).problems).toEqual([
      expect.stringMatching(/otherwise than the target.*b\.svg/),
    ]);
  });

  it("only reports a file that is not drawn alike each time", () => {
    const restored = ["pixels:a", "pixels:B"];
    const { problems, report } = leftAlone({
      urls,
      target,
      restored,
      unsteady: new Set(["chrome://b.svg"]),
    });
    expect(problems).toEqual([]);
    expect(report.unsteady).toEqual(["chrome://b.svg"]);
  });

  it("fails where the target draws nothing, blank or not loaded", () => {
    for (const nothing of [BLANK, ""]) {
      const blank = ["pixels:a", nothing];
      expect(leftAlone({ urls, target: blank, restored: blank, unsteady: none }).problems).toEqual([
        expect.stringMatching(/nothing was measured: chrome:\/\/b\.svg/),
      ]);
    }
  });

  it("only reports an animation drawn blank, but fails one that does not load", () => {
    const unsteady = new Set(["chrome://b.svg"]);
    const blank = ["pixels:a", BLANK];
    const { problems, report } = leftAlone({ urls, target: blank, restored: blank, unsteady });
    expect(problems).toEqual([]);
    expect(report.unsteady).toEqual(["chrome://b.svg"]);
    const unloaded = ["pixels:a", ""];
    expect(leftAlone({ urls, target: unloaded, restored: unloaded, unsteady }).problems).toEqual([
      expect.stringMatching(/nothing was measured: chrome:\/\/b\.svg/),
    ]);
  });

  it("fails on an empty list", () => {
    expect(leftAlone({ urls: [], target: [], restored: [], unsteady: none }).problems).toEqual([
      expect.stringMatching(/No icon URL/),
    ]);
  });
});
