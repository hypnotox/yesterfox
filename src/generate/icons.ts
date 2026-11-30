// The icons. Nova changes them inside their SVG files: a file that differs
// between the designs holds both, as elements of the classes `proton` and
// `nova`, and a `<style>` of its own that shows one of them depending on the
// pref. So no stylesheet of the window has to name an icon to put it back.

import type { RestorePart } from "../restore/restore.ts";

/**
 * Shows Proton's drawing in every icon that holds both.
 *
 * Firefox applies `userContent.css`, and not `userChrome.css`, to the document
 * that an SVG image is, wherever the image is shown. The sheet also applies to
 * web pages, which may use the same class names for anything, so the rules are
 * limited to SVG elements in documents that come with Firefox itself.
 *
 * Nothing here is read from the build. That every icon of a build looks as
 * Proton has it, and nothing else changes, is for the check to show.
 */
export const ICON_PART: RestorePart = {
  namespaces: { svg: "http://www.w3.org/2000/svg" },
  layers: [],
  css: `@-moz-document url-prefix("chrome://"), url-prefix("resource://") {
  svg|*.proton {
    display: revert !important;
  }
  svg|*.nova {
    display: none !important;
  }
}`,
};
