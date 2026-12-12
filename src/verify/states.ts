import type { BrowserConfig } from "../firefox/session.ts";

/** A state of the browser that a check runs in. */
export type State = Pick<BrowserConfig, "density" | "scheme" | "theme">;

/** The browser states that every check runs in, in every scene. */
export const STATES: Readonly<Record<string, State>> = {
  default: { density: "normal", scheme: "light" },
  compact: { density: "compact", scheme: "light" },
  dark: { density: "normal", scheme: "dark" },
};

/**
 * States with an installed theme, each with the scenes of `SCENES` it runs
 * in. A theme sets colours on the root element, which the restore must leave
 * to it, and nothing of shape, so two scenes are enough: the idle window and
 * the URL bar's results, a part left to Nova that inherits them. Dark, which
 * Developer Edition shows by default, sets no colours and makes the window's
 * colour scheme dark, so its state asks for the dark scheme, which the
 * capture checks.
 */
export const THEMED_STATES: Readonly<
  Record<string, State & { readonly scenes: readonly string[] }>
> = {
  alpenglow: {
    density: "normal",
    scheme: "light",
    theme: "alpenglow",
    scenes: ["idle", "urlbarResults"],
  },
  darkTheme: {
    density: "normal",
    scheme: "dark",
    theme: "darkTheme",
    scenes: ["idle", "urlbarResults"],
  },
};

/**
 * The states the restore is checked in, in the scene named `scene`: every
 * one of `STATES`, and those of `THEMED_STATES` that name the scene. The
 * reference build is checked in them, and so is the target, as the target
 * with the theme against the target with the restore and the theme.
 */
export function statesIn(scene: string): Readonly<Record<string, State>> {
  const themed = Object.entries(THEMED_STATES).filter(([, { scenes }]) => scenes.includes(scene));
  return {
    ...STATES,
    ...Object.fromEntries(themed.map(([name, { scenes: _, ...state }]) => [name, state])),
  };
}
