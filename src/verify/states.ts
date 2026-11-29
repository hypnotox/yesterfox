import type { BrowserConfig } from "../firefox/session.ts";

/** The browser states that every check runs in. */
export const STATES: Readonly<Record<string, Pick<BrowserConfig, "density" | "scheme">>> = {
  default: { density: "normal", scheme: "light" },
  compact: { density: "compact", scheme: "light" },
  dark: { density: "normal", scheme: "dark" },
};
