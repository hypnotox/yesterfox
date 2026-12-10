import { describe, expect, it } from "vitest";
import { checkState } from "../../src/capture/capture.ts";
import { HEAD_MARKER, MARKER_PROPERTY, partMarker } from "../../src/restore/restore.ts";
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

  describe("markers", () => {
    const whole = { dir: "chrome", marker: "yesterfox-whole" };
    const joined = {
      dir: "colours+tabs",
      marker: "colours+tabs",
      markers: {
        [HEAD_MARKER]: "yesterfox-head",
        [partMarker("colours")]: "yesterfox-colours",
        [partMarker("tabs")]: "yesterfox-tabs",
      },
    };
    const reporting = (markers: Record<string, string>) => ({
      ...state,
      markers: { ...state.markers, ...markers },
    });

    it("accepts every marker asked for, exact, with the others empty", () => {
      expect(() =>
        checkState({ ...asked, restore: whole }, reporting({ [MARKER_PROPERTY]: whole.marker })),
      ).not.toThrow();
      expect(() =>
        checkState({ ...asked, restore: joined }, reporting(joined.markers)),
      ).not.toThrow();
    });

    it("fails on a marker that is missing or wrong", () => {
      const { [partMarker("tabs")]: _, ...withoutTabs } = joined.markers;
      expect(() => checkState({ ...asked, restore: joined }, reporting(withoutTabs))).toThrow(
        /restore --yesterfox-head yesterfox-head, .*--yesterfox-part-tabs yesterfox-tabs/,
      );
      expect(() =>
        checkState(
          { ...asked, restore: joined },
          reporting({ ...joined.markers, [HEAD_MARKER]: "yesterfox-head-layer-order-reversed" }),
        ),
      ).toThrow(/layer-order-reversed/);
      expect(() => checkState({ ...asked, restore: whole }, state)).toThrow(
        /restore --yesterfox-restore/,
      );
    });

    it("fails on a marker that was not asked for", () => {
      expect(() =>
        checkState(
          { ...asked, restore: joined },
          reporting({ ...joined.markers, [partMarker("menus")]: "yesterfox-menus" }),
        ),
      ).toThrow(/--yesterfox-part-menus/);
      expect(() =>
        checkState(
          { ...asked, restore: joined },
          reporting({ ...joined.markers, [MARKER_PROPERTY]: whole.marker }),
        ),
      ).toThrow(/yesterfox-whole/);
      expect(() => checkState(asked, reporting({ [HEAD_MARKER]: "yesterfox-head" }))).toThrow(
        /no restore/,
      );
    });

    it("fails on a marker the browser did not read at all", () => {
      const { [partMarker("menus")]: _, ...unread } = state.markers;
      expect(() => checkState(asked, { ...state, markers: unread })).toThrow(/no restore/);
    });
  });
});
