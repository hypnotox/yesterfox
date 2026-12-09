---
type: Project Topic
title: User stylesheets in Firefox
description: Tested facts about how Firefox 161 treats userChrome.css and userContent.css, including layer order, shadow trees, revert, SVG images, and the reserved colour keywords that a rule can only take through a style query; read before relying on any CSS behaviour in generated rules.
paths:
  - 'src/generate/**'
  - 'src/restore/**'
---

# User stylesheets in Firefox

`userChrome.css` is a user-origin stylesheet that applies to every browser UI document and inside every shadow tree. The generator's design follows from how Firefox treats such a sheet, which differs from an author sheet in ways no specification describes. Everything here is about the 161.0 release on Linux. Facts marked "tested" were tried by this project's agents in the pinned build with a minimal stylesheet; the others were reported by independent checks and not re-run, though the generator has relied on them without contradiction. Before relying on a behaviour that is not listed, test it the same way.

## Cascade

- **`!important` beats everything in Firefox's own sheets,** and also inline styles and animations (tested). An `!important` token on `:root` beats the inline value that theme code sets, and 21 of the 43 variables themes set are Nova tokens (reported).
- **`[style*="--token:"]` follows what theme code sets.** Firefox writes a theme's tokens into the root element's style attribute through CSSOM, serialised as `--token: value;`, and the selector matches while the token is there and no longer once the theme is switched off (tested).
- **Layers are not reversed for `!important`.** Among a user stylesheet's important declarations, later layers and unlayered rules win, where the CSS specification says earlier layers should and where author sheets do. This holds on 161.0 and 163.0a1 alike (reported, and tested on 161.0). The restore relies on it, Mozilla may fix it, and the restore's marker is the canary ([restore generation](restore-generation.md)).
- **`revert !important`** gives the value of Firefox's built-in sheets, past its author sheets, and a later layer overrides it (tested). Nothing gives "what Firefox's other rules say".
- **`revert !important` also takes away a script's inline style** of the same property, which is of the author origin too. 161 gives the open sidebar box its 8 px of `padding-inline-start` from script, in its style attribute; `#sidebar-box { padding-inline-start: revert !important }` leaves it 0 px, with the style attribute unchanged (tested 2026-12-09). The restore for 162.0 undoes 162's `padding-inline-start: 0` there, and states 162's own 8 px again beneath Proton's rules ([restore generation](restore-generation.md)).
- **Firefox drops a rule it cannot read without a word** (observed), for example one whose selector uses a namespace prefix the sheet does not declare. About 26 rules in the loaded sheets use `html|` or `xul|` prefixes. The restore check reads the loaded stylesheet back for this reason.

## Trees and selectors

- **Selectors match inside a shadow tree but never across its boundary.** A rule copied from a component's sheet therefore applies in every tree.
- **`:host` matches nothing** from a user stylesheet (0 of 147 shadow hosts, reported), and neither does `::part()`; `[part~=…]` on the element itself does.
- **`:where(:root, :root *)` matches no element inside a shadow tree;** an unrestricted selector does (tested).
- **`:root, :host` in a sheet that only shadow trees load** matches nothing as `:root` in the browser but is live in a user stylesheet: 19 tokens leaked onto the root in a prototype (reported).
- **A rule nested in a pseudo-element's rule** (`a::before { &:hover {} }`) matches nothing, as the specification says (tested). Firefox's Windows `browser.css` has one.
- **`@-moz-document url(chrome://browser/content/browser.xhtml)`** works and scopes rules to the main window.

## SVG images

Tested on 161.0 for Linux. An SVG file shown as an image is a document of its own, and Firefox applies `userContent.css` to it, not `userChrome.css`, wherever the image is shown: in a toolbar button, in a component, in a page, and in the process of a web page. Inside it:

- `@-moz-document` sees the URL the image was asked for by, such as `chrome://global/skin/icons/close.svg`, not where it leads, and a file can have several; `url()` does not match one with a fragment, `url-prefix()` does. Selectors in a document that matches cost nothing in the others, but every rule that is not limited to a document is tried on each SVG image.
- An important declaration there beats the file's own `<style>`, so it can decide which elements are drawn. It can change an outline through the `d` property, also of a path inside a `<g>`, and set an icon's fill to `context-fill`. `all: unset` takes away the `transform-origin: 0 0` that Firefox's own sheet gives SVG elements.
- The image keeps the colours it takes from its surroundings (`context-fill` and the like), since it is still Firefox's own file. No pref is needed beyond the one for user stylesheets. A copy of an icon in the profile, which was the earlier plan, does not get them without `svg.context-properties.content.enabled` (reported).

## Conditions and functions

- `@media -moz-pref("browser.nova.enabled")` works in a user stylesheet. A rule wrapped in it would be invisible to the check that the restore changes nothing on Proton, so the output may not contain one.
- `@property` and style queries (`@container style(--token: value)`) work, the former also inside `@media` (tested).
- `env(hairline)` is empty in a user stylesheet and `1.0px` in an author sheet (reported). The `env(-moz-gtk-csd-…)` names do not work in a user stylesheet at all (tested).

## Reserved colour keywords

Seven of Firefox's tokens are set to colours that only its own sheets may use, and four more take their value from them (`--toolbox-text-color-current` and three `--tab-text-color` tokens): `--toolbox-background-color`, `--toolbox-text-color`, their two inactive forms, and `--sidebar-background-color`, `--sidebar-border-color`, `--sidebar-text-color`, set to `-moz-headerbar`, `-moz-sidebar`, and the like.

All of this section was tested. A user stylesheet may write such a keyword out. But a declaration of its own that uses `var()` is parsed again without that right, so it is invalid when the keyword is written beside the `var()` or arrives through it, and the property silently falls back to its initial or inherited value.

On Linux these tokens hold the keywords by default, since `(-moz-native-theme)` is true there. Elsewhere they do in forced colours, and the sidebar ones with a theme that sets no sidebar colours. In the token values of the loaded sheets, colours were the only reserved keywords found, tested against about 50 properties. A value such as `border-area` is also reserved beside `var()`, but occurs only in Nova's rules (reported).

A style query gets around it (tested). `@container style(--token: -moz-sidebar)` matches when the token's value on the element's parent is exactly that keyword, also when the token took it from another token through `var()`. The parent is the one in the flattened tree: a child of a shadow root asks the host, a slotted element asks its slot's chain, and a pseudo-element asks the element it belongs to. The comparison is case-sensitive, it works under parents with `display: none` or `display: contents`, and it follows when the token changes (reported for these details). Inside the query the keyword can be written out, bare or inside `color-mix()`, `image()`, or a shorthand such as `1px solid -moz-sidebarborder`. A rule stated once with `var()` and once more under such a query, later in the same layer, gives the right colour either way: where the query matches, its declaration wins and the invalid one is never used. The root element has no parent to ask, so a query never matches for it. How the generator uses this, and what it keeps out to be sure that the parent's value is the element's, is in [restore generation](restore-generation.md).

Registering those tokens was tried and set aside. `@property` with `<color>` from the user stylesheet makes Firefox compute its own declaration of such a token to the colour, which every rule can then use; in the trial nothing in the idle window then differed from Proton on Linux. But the token is then computed on the root element, so `light-dark()` and system colours no longer follow the colour scheme of the element that uses them, which themes set differently for the toolbar and the sidebar; the token part's own declarations of a registered token cannot name the keyword; and a registered property cannot take the keyword as its initial value. A style query cannot stand in for registration in general: it compares a token with one exact value, so it misses a token whose value holds a keyword inside `color-mix()`.
