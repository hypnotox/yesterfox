// The icons. Nova changes them inside their SVG files: a file that differs
// between the designs holds both drawings, as siblings with the classes
// `proton` and `nova`, and a `<style>` of its own that shows one of them
// depending on the pref. So no stylesheet of the window has to name an icon to
// put it back.

import type { RestorePart } from "../restore/restore.ts";

/**
 * Shows Proton's drawing in every icon that holds both.
 *
 * Firefox applies `userContent.css`, and not `userChrome.css`, to the document
 * that an SVG image is, wherever the image is shown. It applies the sheet to
 * web pages too, which may use the same class names for anything, so the rules
 * are limited to where Firefox's own files come from. The last of those,
 * `page-icon:`, is how the icon of a page is asked for: it gives Firefox's
 * default icon for a page without one, and otherwise the site's own file. So
 * the rules also ask for both drawings side by side, which no file of a site
 * has reason to hold.
 *
 * Nothing here is read from the build. That every icon of a build looks as
 * Proton has it, and nothing else changes, is for the check to show.
 */
export const ICON_PART: RestorePart = {
  namespaces: { svg: "http://www.w3.org/2000/svg" },
  layers: [],
  css: `@-moz-document url-prefix("chrome://"), url-prefix("resource://"), url-prefix("page-icon:") {
  svg|svg > svg|*.proton:has(~ svg|*.nova) {
    display: revert !important;
  }
  svg|svg > svg|*.proton ~ svg|*.nova {
    display: none !important;
  }
}`,
};
