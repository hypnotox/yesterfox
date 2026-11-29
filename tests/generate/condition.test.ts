import { describe, expect, it } from "vitest";
import { reduceNovaCondition } from "../../src/generate/condition.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';
const VERTICAL = '-moz-pref("sidebar.verticalTabs")';

describe("reduceNovaCondition", () => {
  // Every form found in the stylesheets that Firefox 161.0's main window loads.
  // What does not involve the pref stays exactly as Firefox wrote it.
  it.each([
    [NOVA, "always", "never"],
    [`not ${NOVA}`, "never", "always"],
    [`${NOVA} and (not (forced-colors))`, "(not (forced-colors))", "never"],
    [
      `${NOVA} and (not ((forced-colors) or (-moz-native-theme)))`,
      "(not ((forced-colors) or (-moz-native-theme)))",
      "never",
    ],
    [`${VERTICAL} or ${NOVA}`, "always", VERTICAL],
    [
      `(not ${NOVA}) and (-moz-platform: macos) and (prefers-contrast)`,
      "never",
      "(-moz-platform: macos) and (prefers-contrast)",
    ],
    [`(-moz-overlay-scrollbars) and (not ${NOVA})`, "never", "(-moz-overlay-scrollbars)"],
    [`${NOVA} and (not ${VERTICAL})`, `(not ${VERTICAL})`, "never"],
    [`${NOVA} and ${VERTICAL}`, VERTICAL, "never"],
  ])("reduces %s", (params, withNova, withoutNova) => {
    const text = (reduced: ReturnType<typeof reduceNovaCondition>) =>
      typeof reduced === "string" ? reduced : reduced.remaining;
    expect(text(reduceNovaCondition(params, true))).toBe(withNova);
    expect(text(reduceNovaCondition(params, false))).toBe(withoutNova);
  });

  it("keeps a condition that does not involve the pref as written", () => {
    const params = "(min-width: 600px) and (prefers-color-scheme: dark)";
    expect(reduceNovaCondition(params, true)).toEqual({ remaining: params });
  });

  it("treats a list of queries as alternatives", () => {
    expect(reduceNovaCondition(`${NOVA}, (forced-colors)`, true)).toBe("always");
    expect(reduceNovaCondition(`${NOVA}, (forced-colors)`, false)).toEqual({
      remaining: "(forced-colors)",
    });
    expect(reduceNovaCondition(`${NOVA}, not ${NOVA}`, false)).toBe("always");
  });

  it("reads the pref inside nested parentheses", () => {
    expect(reduceNovaCondition(`(not (${NOVA})) and (forced-colors)`, false)).toEqual({
      remaining: "(forced-colors)",
    });
    expect(reduceNovaCondition(`not ((${NOVA}) or (forced-colors))`, true)).toBe("never");
  });

  it("refuses a form of the pref it does not know, rather than guess", () => {
    expect(() => reduceNovaCondition('-moz-pref("browser.nova.enabled", 2)', true)).toThrow(
      /Cannot read/,
    );
    expect(() => reduceNovaCondition(`${NOVA} and`, true)).toThrow(/Cannot read/);
  });
});
