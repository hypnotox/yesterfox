// Installed themes. Firefox shows a theme by setting attributes on the root
// element of the window and its colours as custom properties in the root's
// own style attribute, which the restore must not take away.

/** The themes a browser can be started with, by the id of their add-on. */
export const THEMES = {
  /** Firefox's built-in Alpenglow, a static theme of colours and images. */
  alpenglow: "firefox-alpenglow@mozilla.org",
  /**
   * Firefox's built-in Dark, a static theme of colours that also makes the
   * window's colour scheme dark. Developer Edition shows it by default.
   */
  darkTheme: "firefox-compact-dark@mozilla.org",
} as const;

export type Theme = keyof typeof THEMES;

/** The id of the theme Firefox shows when no other is enabled. */
export const DEFAULT_THEME_ID = "default-theme@mozilla.org";

/** The id of the theme that a browser started with `theme`, or with none, must show. */
export function themeIdOf(theme: Theme | undefined): string {
  return theme === undefined ? DEFAULT_THEME_ID : THEMES[theme];
}

/**
 * How long a theme may take to be known and to show once it is enabled. Well
 * above what it takes, since several browsers start at once and Windows has
 * been slow then, and half the session's script timeout, so that a theme that
 * does not show fails with its own message.
 */
export const THEME_TIMEOUT_MS = 60_000;

/**
 * Prefs that make a theme show the same in every profile. Firefox gives an
 * add-on a random internal id in each profile, and the URLs of a theme's
 * images hold it (`moz-extension://<id>/…`), so two browsers would differ in
 * them. The pref fixes it.
 */
export function themePrefs(theme: Theme): Record<string, string> {
  return {
    "extensions.webextensions.uuids": JSON.stringify({
      [THEMES[theme]]: "00000000-0000-4000-8000-000000000001",
    }),
  };
}

// Provided by Firefox to scripts that run in the browser UI.
declare const ChromeUtils: { importESModule(url: string): Record<string, unknown> };

/**
 * Enables the theme whose add-on has the id `id`, and resolves once the
 * window shows it, which Firefox says in the root element's
 * `theme-effective-id`. Throws if either takes longer than `timeoutMs`. Runs
 * inside Firefox: only its source is sent, so it must not use anything else
 * from this module.
 */
export async function enableTheme(id: string, timeoutMs: number): Promise<void> {
  const { AddonManager } = ChromeUtils.importESModule(
    "resource://gre/modules/AddonManager.sys.mjs",
  ) as {
    AddonManager: { getAddonByID(id: string): Promise<{ enable(): Promise<void> } | null> };
  };
  const shown = () => document.documentElement.getAttribute("theme-effective-id");
  const until = Date.now() + timeoutMs;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 100));
  // The add-on manager knows the built-in themes only once it has started.
  let addon = await AddonManager.getAddonByID(id);
  while (!addon) {
    if (Date.now() > until) throw new Error(`Firefox has no add-on ${id}.`);
    await wait();
    addon = await AddonManager.getAddonByID(id);
  }
  await addon.enable();
  while (shown() !== id) {
    if (Date.now() > until) throw new Error(`The theme ${id} did not show; ${shown()} does.`);
    await wait();
  }
}
