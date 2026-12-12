import { describe, expect, it } from "vitest";
import { SCENES } from "../../src/firefox/scenes.ts";
import { STATES, statesIn, THEMED_STATES } from "../../src/verify/states.ts";

describe("statesIn", () => {
  it("adds the themed states to every state in the scenes they name, and only there", () => {
    expect(statesIn("idle")).toEqual({
      ...STATES,
      alpenglow: { density: "normal", scheme: "light", theme: "alpenglow" },
      darkTheme: { density: "normal", scheme: "dark", theme: "darkTheme" },
    });
    expect(Object.keys(statesIn("urlbarResults"))).toEqual(
      expect.arrayContaining(["alpenglow", "darkTheme"]),
    );
    expect(statesIn("sidebarOpen")).toEqual(STATES);
  });

  it("names only scenes that exist, since a misspelt one would check nothing", () => {
    const named = Object.values(THEMED_STATES).flatMap(({ scenes }) => scenes);
    expect(named.filter((scene) => !(scene in SCENES))).toEqual([]);
  });
});
