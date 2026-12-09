---
type: Project Topic
title: Restore generation
description: How the generator probes the running browser's stylesheets and derives the token rules and the property rules of userChrome.css, how userContent.css draws the icons anew, what it refuses or leaves alone, and its known approximations; read before changing anything under src/generate or src/restore.
paths:
  - 'src/generate/**'
  - 'src/restore/**'
  - 'src/verify-restore.ts'
  - 'tests/generate/**'
  - 'tests/restore/**'
  - 'tests/helpers/sheets.ts'
---

# Restore generation

The generator turns the stylesheets of the running pinned Firefox 161 into `userChrome.css`, and the Proton drawings of its icons into a `userContent.css`. It has three steps: `probeBuild` in `derive.ts` asks the build in every scene, `deriveRestore` derives the parts from what was probed, and `writeRestore` in `src/restore/restore.ts` writes the `chrome/` folder. `deriveRestore` owns what the restore consists of: in `userChrome.css` two parts in this order, design tokens (`tokens.ts`) and standard properties (`properties.ts`), and in `userContent.css` the icons (`icons.ts`). Why the generator works by replaying Proton's own declarations is in [how the restore is derived](../decisions/derived-restore.md). What a user stylesheet can and cannot do in Firefox, which most of the rules below follow from, is in [user stylesheets](user-stylesheets.md).

Both parts read the sheets through `readDeclarations` in `declarations.ts`: every declaration with the selectors of its rule standing on their own, the conditions and the cascade layer around it, and whether it holds with Nova, with Proton, or differently for each. They write rules through `writeRules`, and take the order of the layers they state Firefox's declarations in from `replayLayers`, which is the one place to change if Mozilla changes how a user stylesheet's important declarations are ordered across layers. A part differs from another in what it makes of the declarations, not in how it reads them; keep it that way, since two readings drift apart.

Change the generator against `npm run verify:restore` ([restore check](restore-check.md)), and cover in a unit test whatever the checked scenes do not exercise: the check passes for several wrong generators.

## The probe

`probeSheets` in `sheets.ts` asks a running browser for every stylesheet its window loads: the document's list, one list per kind of shadow host, and each sheet's source text, fetched from its `chrome://` URL. It does this once in each scene of `SCENES` ([Firefox builds](firefox-builds.md)) and puts the answers together (`mergeLoadedSheets`), because the idle window does not hold every kind of element: a notification bar, for one, exists only once a page shows one, with two stylesheets of its own. The scenes must agree on the document's own list of sheets and on each sheet's text, or the generator refuses. What the engine says whatever the window shows is asked once, apart from the sheets (`collectEngineFacts`): the longhands of every property, and which colour keywords in the sheets are reserved. In the idle window on Linux that is 317 sheet entries: 93 in the document and 224 in shadow roots of 20 kinds of host, 103 distinct texts of about 1 MB. The list is the same with Nova on and off, the same immediately and six seconds later, and no built-in (user-agent) sheet names the pref or declares a token (reported). The probed sheets are 33 of the 99 CSS files in the build that mention the pref; the rest belong to other documents ([project](project.md)).

Every browser the probe asks, for sheets and for icons, must report the pinned reference version with Proton showing, or the probe fails (`expectBuild` in `sheets.ts`). A target such as 162.0 locks Nova on whatever it is started with, so a probe of it would read Nova's sheets as Proton's.

In each scene the probe first has panels and menus fill their shadow trees (`ensureInitialized`), then records which kinds of element the window holds (`elementKinds`) and which kinds of host still have an empty shadow tree (`unprobedHosts`). A kind counts as read if one scene shows its shadow tree filled. With the four scenes that is 96 kinds on Linux, and one kind stays unread on all three systems, `sidebar-main`.

`sheetOccurrences` lays the sheets out as they apply, one occurrence per sheet and tree:

- A sheet that the document and shadow trees both load is carried over once for each. In the document's copy, parts that require `:host` are dropped. In the shadow copy, `:root` parts are dropped and `:host` becomes the tag names of the elements that load the sheet.
- A sheet that the document loads twice is carried over in both places; one that a shadow tree loads twice counts where it applies last.
- Shadow trees load shared sheets in different relative positions, so their lists are merged into one order that agrees with each.

The three systems' CSS is nearly the same: 10 (Windows) and 12 (macOS) of 784 CSS files differ from Linux (reported). No command generates from another system's probe, but a short script can: read `probe.json` from that system's report artifact and call `deriveRestore(probe, withTargetUrls(probe.icons, probe.target))`. The check writes the probe before it derives, so the probe is there when the generator refuses. That reproduces the other system's stylesheet on Linux, where the Linux build can at least say whether it loads every declaration.

## Nova conditions

`reduceNovaCondition` in `condition.ts` reduces a media condition, for Nova on or off, to always, never, or a remaining condition, and fails on a form it does not know. The loaded sheets hold 8 compound forms, such as `(not nova) and (-moz-platform: macos) and (prefers-contrast)` and `sidebar.verticalTabs or nova`, and two imports under the pref (`urlbar/view-nova.css` and `urlbar/view-proton.css`). Conditions on other prefs are kept as written. The output must contain no condition on `browser.nova.enabled`.

## What the restore may reach

`reachable` in `selectors.ts` limits both parts. `revert` and `inherit` undo whatever an element has, whether the generator read it or not, and Proton's rules only fit Proton's elements. So the restore reaches:

- only kinds of element, by tag name, that the window held in one of the probed scenes, since a kind that was absent may be a custom element with rules in a shadow tree of its own, so what a scene shows is also what the restore can put back there;
- no child of an element whose shadow tree was still empty then; and
- nothing in a part of the window that Nova's script builds differently, listed in `structure.ts` (so far `.urlbarView`, the list of results under the URL bar). A part added there is something users do not get back: add it to the list in the [project topic](project.md) too.

Because tokens are inherited, and a token is worked out where it is declared, the root of a part left to Nova is handed Nova's tokens: for every token the restore bears on and every token that takes its value from one, each declaration Nova makes on an element around the part is stated again for the part, those on the root element first and those on an element in between above them, and tokens that only Proton declares are reset.

## Lining up a target with Proton

The restore for a target, such as 162.0, is to undo what the target does and state Proton's declarations from 161 again, as the owner decided ([later targets](../decisions/later-targets.md)). `alignBuilds` in `align.ts` sorts the declarations of the two builds for that. It takes each build's declarations as `readDeclarations` reads them with that build's own longhands, and compares those of 161 that hold with the pref off, Proton's, with those of the target that hold with the pref on, since a target locks Nova on. `deriveRestore` does not call it yet.

Two declarations are twins if they agree in all of these:

- the tree: the document, or the shadow trees of the same kinds of element, in any order;
- the layer and the selector;
- the property, the value, and the importance;
- an unmodelled at-rule around them;
- the other conditions, with the pref reduced for each design.

The sheet's URL is left out, so a declaration that moved to another sheet still pairs, as do the two `urlbar/view-*.css` sheets that 161 imports under opposite conditions. Pairing is one to one. A twin in the same sheet is taken first, and a declaration that holds whatever the pref says takes its twin before one that holds only with Nova. Aligning 161 with itself then finds nothing of the target's own and no base drift (unit test, and on Linux's probe).

What pairing does not see:

- **A sheet whose hosts change.** If the target loads a shadow sheet for other kinds of element than 161 does, none of its declarations pair: the target's count as its own and Proton's as base drift, stated again. All 49 shadow sheets of 161.0 have the same hosts in 162.0 on Linux.
- **Order in the cascade.** Pairing counts equal declarations and does not compare where they stand. If the target swaps the values of two declarations that compete, such as two sheets or two rules of equal specificity that set `red` and `blue`, both still pair, and nothing is undone or stated again. Only the restore check in a captured scene sees that.

| Standing | Of | Meaning | Tokens | Properties |
|---|---|---|---|---|
| `kept` / `protonKept` | both | twins | 2,823 | 8,529 |
| `novaBlock` | target | holds only with Nova; undone | 1,126 | 647 |
| `movedOut` | target | holds either way, with the same sheet, place, and value as a 161 declaration that holds only with Nova; undone | 0 | 0 |
| `changedBeside` | target | holds either way, in a rule beside a 161 declaration that holds only with Nova, where Proton sets the property only to other values; undone | 40 | 2 |
| `base` | target | anything else of the target's own; left be | 18 | 158 |
| `protonOnly161` | Proton | no twin, and holds only with Proton in 161 | 96 | 338 |
| `baseDrift` | Proton | no twin, although it holds either way in 161: the target changed it | 47 | 161 |

The numbers are 161.0 against 162.0 on Linux, from the probes of 2026-12-09 (tested). The only twins in different sheets are the 464 of the `urlbar/view-*.css` pair. `changedBeside` is a heuristic: whether it changes what the restore does is not yet measured.

**URL aliases.** A value names an icon by URL, and the target may have the same file under another one. `urlAliases` in `icons.ts` maps the URL of each icon that `locateIcons` found by its bytes elsewhere to the target's URL for it. That is the first of its URLs that the target's stylesheets name, read against the sheet for a relative one, or else the URL its archive gives it. `alignBuilds` reads Proton's values with these URLs, so they pair, and its Proton declarations carry the target's URL. Only absolute URLs in values are replaced. On Linux 162.0 that is the five media icons ([the icon part](#the-icon-part)): three go to `resource://content-accessible/media/`, as 162's sheets name them, and `play-fill.svg` and `pause-fill.svg`, which they do not name, to `resource://gre/contentaccessible/media/`. Without the aliases, 7 of Proton's declarations, among them the mute buttons of the tab list and the mini window, count as base drift.

`locateIcons` looks only for the icons of 161 that ask for the Nova pref, so an icon that does not ask for it and moved gets no alias: Proton's declarations that name it find no twin and are stated again with 161's URL, which the target may not load. On Linux, Proton's declarations without a twin name four icons that have no alias, `close-12.svg`, `bookmark-12.svg`, `pin-12.svg`, and `open-tabs.svg`, all in declarations that hold only with Proton and by URLs that 162's sheets also name. Whether those URLs load in 162 is not yet checked.

## The token part

For every token that some rule sets differently depending on the pref, in either polarity, Nova's own declarations are cancelled with `inherit !important` in the lowest layer and Proton's are stated again as written: same selectors, same order, same other conditions.

- **Either polarity matters.** 55 tokens have their Proton value only in a `not` block over a base that already holds Nova's value, among them `--tab-min-height`, `--link-color`, and `--focus-outline-color`.
- **Firefox's own `!important` is kept apart.** Declarations that Firefox marks important go into layers of their own above the others, in the reverse of the normal order, as in the property part.
- **A condition such as `a or nova`** holds with either design, under different further conditions. What it declares is undone as Nova has it and stated again under what remains of the condition with Nova off.
- **Refused,** by throwing: a token that depends on the pref inside an at-rule other than `@media`, `@layer`, `@supports`, `@container`, and `@starting-style`, and nested or unnamed layers.
- **Kept as written.** A token's value is carried over with its comments, since a token computes to its text and the check compares that text with Proton's.
- **What an installed theme sets on the root element wins, as with Proton.** Firefox shows a theme by writing its colours, as tokens, into the root element's style attribute (`LightweightThemeConsumer`), and removes from it each one the theme does not set. That style beats Firefox's declarations but loses to an important declaration of a user stylesheet ([user stylesheets](user-stylesheets.md)). So each declaration about the root element itself, not a pseudo-element of it, that Firefox does not mark important carries `:where(:not([style*="--token:"]))`, which adds no specificity (`yieldingToInline` in `tokens.ts`): what cancels Nova's, Proton's replay, what is handed back to a part left to Nova, and the reset of tokens only Proton declares there. Without a theme the root has no style attribute and nothing changes. With one, a token the theme sets is the theme's, as with Proton, and one it leaves unset gets Proton's replay, Proton's own `[lwtheme]` rules included. It needs no list of the theme's tokens, which Firefox does not export (`toolkitVariableMap`), and covers whatever else sets a token in the root's style.
- **Not scoped to the main window.** The token rules are not wrapped in `@-moz-document` and not restricted to the document's tree. In the Library window 123 main-window tokens leak in, although its No-op comparison is empty (reported).

On Linux the part deals with 531 tokens: 469 have a Proton declaration stated again and 62 exist only under Nova and are cancelled. It costs nothing measurable.

With the built-in Alpenglow theme and without the root's style taken into account, the restore changed Proton itself on 161.0 for Linux: 34 tokens on the root element and, across the idle window outside the parts left to Nova, 53,125 token values and 5,114 standard values on 1,541 elements; with it, nothing (tested 2026-12-09). Switching the theme off again while the window is open leaves every token the restore bears on as in a window that never had one (tested). It makes `userChrome.css` about 205 KB, 7.7%, larger, since each declaration about the root element has a selector of its own. Tried and set aside:

- **Limiting the rules on the root element to `:not([lwtheme])`.** Under a theme the window then takes Nova's shapes and spacing: with Alpenglow 1,382 differences from Proton remained in the idle window, and all four sentinels failed.
- **Leaving out the tokens that hold colours.** Users without a theme would keep Nova's colours on at least the 21 tokens that themes set, and telling a colour by its value fails for values with `var()`.
- **Taking the style into account on every element.** A theme sets only the root's, and it would let a token that a script sets on some element and that only Nova declares survive; the token part grew to 1.17 MB.

A theme's value of a token that only Nova declares important on the root element would still be lost: Nova's declaration is undone with an important one, which beats the style. No such case is known in 161.0. The one important token on the root that Nova changes, `--tabpanel-background-color` in a private window, is important under Proton too, with its purple gradient (`content-area.css`). It beats a theme's new tab page colour under Proton as well, and the restore states Proton's again.

## The property part

Each declaration of a standard property that depends on the pref is undone with `revert !important`, and above that every declaration Proton makes of the same group of properties is stated again, important, in Firefox's order. Elements that only Proton has a rule for get the same replay without the undoing.

- **Groups of properties** are the longhands joined by every shorthand in use and by the physical and logical name of one thing (`padding-left`, `padding-inline-start`). The longhands of each property come from the build, the logical pairing from the names.
- **Only the elements concerned.** The replayed rules are nested in one rule per layer and group, `:where(<every selector of a pref-dependent declaration in the group>)`. A Proton rule is left out only if its selector provably cannot name the same element as any of those (`mayCoincide`): another id, another tag name, or another pseudo-element.
- **What both designs declare alike is left be.** Firefox imports the two `urlbar/view-*.css` sheets under opposite conditions, so every declaration in them depends on the pref, although 522 are the same in both. A Nova declaration with a Proton twin (same tree, layer, selector, property, value, and other conditions) is not undone, and the twin counts as a declaration that holds either way.
- **Scope.** The rules are wrapped in `@-moz-document url(<the probed document>)`, since the argument that every competitor is replayed holds only for the document whose sheets were probed. Rules from the document's sheets carry `:where(:root, :root *)`, which matches no element inside a shadow tree.
- **Order.** Cascade layers, lowest first: what undoes Nova's declarations, shadow trees' rules, the document's rules in Firefox's layers and then outside any layer. Firefox's own important declarations go into layers of their own in the reverse of the normal order, as Firefox orders them: unlayered first, then its layers from last to first, the document's below a shadow tree's.
- **A possibly reserved colour is taken through a style query.** A Proton declaration whose value takes one token that may hold a reserved colour is stated as it is, and once more for each keyword the token may hold, with the keyword written out, under `@container style(--token: keyword)` ([user stylesheets](user-stylesheets.md)). This is done only where it is sure to be right (`holdingsOf` and `statementsFor` in `properties.ts`): every declaration of the token is such a keyword and nothing else, or free of one, or one `var()` of a token of which the same holds; the token is the value's only `var()`, without a fallback; and whatever the rule could be about whose own value of the token need not be its parent's is kept out of the group: an element or pseudo-element that declares the token itself, and the root element. On Linux 34 declarations are stated this way, among them the sidebar's box, outline, header, and splitter, the tabs' text colour, and `body`'s colours; `derivation.json` lists them as `queried`, and what is kept out for them as `keptOutForQueries`. In 161 the tokens concerned, seven and four that take their value from them, are declared on the root element and on a `menupopup` with a class that nothing in the window has, so no real element is kept out. None of these safeguards shows in the checked scenes; unit tests hold them.
- **What a user stylesheet cannot state leaves its elements alone.** If a Proton declaration cannot be stated, the replay would be missing a competitor, so every element its selector matches is kept out of the undoing and the replay of that group and keeps Nova's rules there, with Proton's tokens. This applies to values with `env()` other than `env(hairline)`, and to values with `var()` that contain a reserved colour keyword or take a token that may hold one where a query cannot stand in: beside another `var()`, or a token that holds a keyword inside a function. The same goes for the children of a shadow host whose sheets have a `::slotted()` rule for the group, and for a host with a `:host-context()` rule. On Linux that is 37 declarations, listed in `derivation.json`: `::slotted()` rules, the window's corner radius from `env()`, and background images of tab overlays and of the floating toolbox that take two tokens. None of them shows as a difference in the checked scenes.
- **Refused or reported.** A pref-dependent declaration inside an at-rule other than `@media`, `@supports`, `@container`, `@starting-style`, and `@layer`, nested layers, and a pref-dependent Proton declaration that cannot be stated are refused. Rules for the inside of a shadow tree and `::part()` rules are reported as not carried over. A rule nested in a pseudo-element's rule is not read at all, since it matches nothing in Firefox either. On Linux that is nine rules: six for the find bar's fields and buttons, one for a row of the sidebar's tab preview, one `::part()` rule of the search-mode switcher, and `:host(.infobar) .icon-container`, which places the icon of a notification bar.

On Linux the loaded sheets hold 1,134 declarations of standard properties that apply only with Nova and 860 that apply only with Proton, against 8,040 that apply either way; 632 and 661 of the first two are the `urlbar/view-*.css` sheets. The stylesheet is about 2.7 MB: 714 undoing declarations, about 8,700 replayed ones counted once for each selector, and about 1,870 handed back to the URL bar's results. It was about 2.0 MB when only the idle window was probed. The cost is in [how the restore is derived](../decisions/derived-restore.md).

## The icon part

Nova changes an icon inside its SVG file. A file that differs between the designs holds both drawings, as elements with the classes `proton` and `nova`, and a `<style>` of its own that shows one of them depending on the pref: 208 of 1,154 files on 161.0 for Linux (observed). Mozilla removes Proton's drawings from them, and six had gone in 162.0b4 and in 162.0 (Linux). So the restore does not use what a file holds of Proton. `deriveIconRestore` in `icons.ts` reads all of Proton's drawings from the reference build and draws each of them anew on the file the browser has, in `userContent.css`, which Firefox applies to the document that an SVG image is ([user stylesheets](user-stylesheets.md)).

- **One rule per icon,** under `@-moz-document` with the URLs by which Firefox asks for it. It hides everything in the file and shows the first path in it with Proton's outline (the CSS property `d`) and every paint stated, down from the root of Proton's file, so that nothing is taken from the file. Shapes painted alike are one outline. An icon with several paints, 24 of them, uses paths beside each other, and two of those a circle below a path, as Nova's drawing offers them without Proton's.
- **Every URL of it.** An image's document has the URL it was asked for by, and that is not always the one the archives' manifests give the file: an override lets one URL stand for another (`chrome://browser/skin/canvas.svg`), and form autofill registers `chrome://formautofill/` while Firefox runs. `findUrls` in `src/capture/icons.ts` reads the absolute `chrome:` and `resource:` URLs of images out of the text files of the archives (eight file types) and resolves each with Firefox's own registries; five of the 208 have one more each on Linux and Windows and four on macOS. Relative URLs, and those put together in script, are not seen; of the 208 none is asked for by one that differs (reviewed on Linux). Without them four icons that Firefox uses stayed Nova's while the check passed, since it had drawn them by their other URL.
- **And every URL the target has for it.** One restore serves 161 and the target, 162.0, so each rule names the URLs of both builds. `locateIcons` in `icons.ts` finds each of 161's files in the target, at the same path in the same archive, or else as the one file there with the same bytes, and asks the target's registries for that file's URLs as `findUrls` does in 161. The generator refuses an icon it cannot find so (`withTargetUrls`), since the restore would leave it Nova's in the target. Only the URLs come from the target; what is drawn comes from 161. `userChrome.css` is derived without the icons, so its rules are the same as without the target's URLs; the check asserts that only as a guard against a later change to the generator, and only the marker differs, since that names both stylesheets. On Linux (162.0) 203 files kept their path and 5 moved with the same bytes, `audio.svg`, `audio-muted.svg`, `picture-in-picture-open.svg`, `play-fill.svg`, and `pause-fill.svg`, from `chrome://global/skin/media/` to `resource://content-accessible/media/`, which adds 10 URLs, each of those also by `resource://gre/contentaccessible/media/` (tested 2026-12-09). `probe.json` holds what was found as `target`.
- **Not by what is in the file.** Such a rule would be tried on every image in Firefox: loading the 208 icons took 6.4 seconds in place of 0.2, on a busy machine (tested). The default page icon below is the one exception, and only for `page-icon:`.
- **Refused or reported:** what the generator does not know, such as a mask, a transform other than a scale, or a clip of another shape than a square path or a rectangle of at least 16 by 16, is left out and listed in `derivation.json` as `notRedrawn`; the check then fails. None is. `faintLeftOut` lists an icon of which a shape with at most a tenth of the paint's strength is left out for lack of elements: the tint of `places/tag.svg`.
- **The default page icon** is asked for by `page-icon:`, which is how bookmarks, history, and the URL bar ask for the icon of a page and which also gives the sites' own. It is redrawn there as well, only where the file holds Firefox's own Nova outline. If Mozilla changes that outline, the check fails and the generator has to take it from the build it is for.
- **Wherever such a file is shown,** as with the pref off: in other Firefox pages and in the controls of a video in a web page too (tested for the latter). An SVG in a page is not affected, even if it is a copy of an icon of Firefox (tested), and neither is a site's icon. Where Nova's CSS or script names another file, the file it names stays as it is, unless the property part restores the CSS.
- **What it still depends on in a later build:** the file being found there by path or by bytes (above), and what the file holds in Nova's drawing: a path, for the 24 icons with several paints as many beside each other, and the same view box. The check strips Proton's drawing out of all the files and requires the same result, and draws the icons in the target ([restore check](restore-check.md)). A trial on 162.0b4, Developer Edition included, and 163.0a1 (Linux) found all 208 in the build by name and Nova drawing, and drew them at the 218 URLs found for them there no further off than on 161.
- **How close:** of the 208, 141 come out identical in pixels to Proton's at 48 pixels, 49 off by at most 8 of 255, 17 by at most 32, and one by 33 in one pixel (Linux, 161.0; hosted Windows and macOS have one icon more, which is identical, and the same otherwise). All but one are a few pixels at edges, which joining shapes into one outline moves; the one is the tag icon, whose missing tint shows over a third of its surface.
- **Cost:** 260 KB of rules; loading a page and loading the icons took as long with and without them, within the noise of a busy machine.

Three files, `pdf.svg` in 162 and 163 and `search-indicator-badge-add.svg` and `tabbrowser/loading.svg` in 163, are drawn otherwise than in 161 without asking for the pref; whether that is Nova or anything else is not known.

## The stylesheets

`assembleStylesheets` in `restore.ts` joins the parts of each stylesheet: the MPL-2.0 header, the namespace prefixes the selectors use (`html|`, `xul|`), the layer order with earlier parts below later ones, and the marker. The marker is a custom property on the root that names the exact text of both stylesheets, so a capture can prove which restore the browser loaded. It stands in `userChrome.css` and so proves that only that sheet was applied; that `userContent.css` was shows in the icons. It is declared in two layers and reads as expected only while Firefox lets a later layer win among a user stylesheet's important declarations; otherwise every capture with a restore fails and says "layer-order-reversed".

`derivation.json` in the check's reports lists what each part could not carry over, left alone, or substituted.

## Known approximations and gaps

- A sheet's default namespace is not carried over, so its unprefixed selectors match any namespace.
- `env(hairline)` becomes `1.0px` in both parts (`withoutHairline`), which is too thick on displays with more than one device pixel per CSS pixel: Proton's value is `0.5px` at 2x.
- Two rules with a pref-dependent token declaration are not carried over: `#PopupSearchAutoComplete::part(content)` in each of the `urlbar/view-*.css` sheets.
- **Vertical tabs are outside the probe.** With `sidebar.revamp` and `sidebar.verticalTabs` on, `sidebar-main`, `sidebar-pins-promo`, and `moz-card` load four sheets the idle probe lacks, three of which mention the pref (reported).
- **An inline style or animation loses** to the restore on any element it reaches, except a token in the root element's own style, which the token part gives way to. Leaving alike declarations be removed the one known case, `.search-one-offs` in the open URL bar.
