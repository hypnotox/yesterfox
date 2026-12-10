import { describe, expect, it } from "vitest";
import { checkState } from "../../src/capture/capture.ts";
import { makeCapture } from "../helpers/capture.ts";

const asked = { nova: false, density: "normal", scheme: "light" } as const;
const { state } = makeCapture({});

describe("checkState", () => {
  it("accepts the state asked for", () => {
    expect(() => checkState(asked, state)).not.toThrow();
    expect(() =>
      checkState(
        { ...asked, theme: "alpenglow" },
        { ...state, theme: "firefox-alpenglow@mozilla.org" },
      ),
    ).not.toThrow();
  });

  it("fails on a theme that did not show, or one that was not asked for", () => {
    expect(() => checkState({ ...asked, theme: "alpenglow" }, state)).toThrow(
      /Asked for .*theme alpenglow.*default-theme@mozilla\.org/,
    );
    expect(() => checkState(asked, { ...state, theme: "firefox-alpenglow@mozilla.org" })).toThrow(
      /no theme/,
    );
  });

  it("fails on any other part of the state that is not as asked", () => {
    expect(() => checkState({ ...asked, nova: true }, state)).toThrow(/Asked for nova true/);
    expect(() => checkState({ ...asked, scheme: "dark" }, state)).toThrow(/scheme dark/);
  });
});
