---
type: Project Topic
title: Measurement
description: What a capture records, how elements are keyed and differences counted, how icons are drawn, and how the instrument check and the recorded lists under reference/ guard the instrument; read before changing capture, compare, the sentinels, the states, or the recorded lists.
paths:
  - 'src/capture/**'
  - 'src/compare/**'
  - 'src/verify/instrument.ts'
  - 'src/verify/renames.ts'
  - 'src/verify/states.ts'
  - 'src/verify-reference.ts'
  - 'reference/**'
  - 'tests/capture/**'
  - 'tests/compare/**'
  - 'tests/verify/instrument.test.ts'
  - 'tests/verify/renames.test.ts'
  - 'tests/helpers/capture.ts'
---

# Measurement

The instrument is capture and compare. Every check of the restore has the form "this comparison is empty", so the instrument has a check of its own, `npm run verify:reference`. The reasons for measuring instead of comparing pixels are in [verification by measurement](../decisions/measured-verification.md).

## What a capture records

`captureWindow` in `src/capture/capture.ts` starts one browser in one state and scene and records every element of the main window, including those in shadow trees. `src/capture/model.ts` documents the format.

- **Per element:** its bounding box and its computed standard properties, without logical aliases such as `block-size`, whose values the physical properties already carry: 345 properties, 346 on macOS. Custom properties are not recorded unless the caller names them, as the restore check does for tokens. Asking by name matters: listing custom properties through the computed style is lossy in this build (on `#tabContextMenu` it gave 7 names twice and left out names that `getPropertyValue` returns; reported). Token counts from before 2026-11-29 that came from such listings may be off.
- **Pseudo-elements:** each `::before` and `::after` whose computed `content` is not `none` is recorded right after its element, with its computed standard properties and no box, since Firefox gives none for a pseudo-element. Comparisons treat it as an element whose box is never compared. An element without a computed style, as in a closed menu, has none. In the idle window of 161.0 with Proton on Linux that is 68 pseudo-elements: 27 hold a literal string in the build's language, such as a toolbar button's label or a tooltip's text, 10 the keyword `-moz-label-content`, which stands for a XUL label's text, one a zero-width space with empty alternative text, and the other 30 empty content. Since `content` holds such strings, a text that another build changes shows as a difference in `content` that no stylesheet can put back. Recording them made each snapshot take about 270 instead of 235 ms and a capture 3% larger (tested 2026-12-09). Between the designs in 161.0 on Linux, five have differences of their own in each state: the background colour of a `::before` in each of the three toggles of the more-actions menu, the size of one inside the first tab, and `left` and `right` of the one on the vertical tabs' new-tab button; one, on the AI window toggle, exists only under Nova.
- **Inheritance:** each element records the element it inherits from, and the capture records which properties inherit. A pseudo-element inherits from its element.
- **Element keys:** the nearest ancestor with an id that is unique in its tree and that Firefox does not count up, then a path of tag names and positions among same-tag siblings; `>>` steps into a shadow tree, and a pseudo-element's key is its element's with `::before` or `::after`. Keys are unique within a capture. A `tag#id` path was not: it identified only 1,849 of 2,250 elements, not counting pseudo-elements (reported).
- **A hint per element:** its tag, then the first of `href`, `src`, `data-l10n-id`, `anonid`, `part`, and `name` that it has with a value, as in `link[href=chrome://global/skin/global.css]`; never a class or a state attribute. A pseudo-element's hint is `::before` or `::after`. It is used only to tell whether a key names the same element in two builds (below).
- **A mark:** elements inside a part named by a selector the caller passes are marked, which the restore check uses for the parts left to Nova.
- **A picture, when asked for** (`screenshot`): once the window has settled, Marionette's screenshot of the whole window, written as a PNG for a person to look at; nothing compares it.
- **The state the browser reports,** including the marker of the restore it loaded and the theme the window shows, by the id Firefox gives it in the root element's `theme-effective-id` (`default-theme@mozilla.org` without one). A capture fails if that is not the state, restore, and theme asked for (`checkState` in `capture.ts`).
- **When:** once three snapshots in a row, 750 ms apart, are identical. This replaced a fixed wait. A window that does not come to that within 90 seconds fails and says how many snapshots were taken, how long each took, and what changed last. A capture records how long the window took to settle, how many snapshots that was, how long taking each one took (`settled.snapshotMs`, without the wait between them), and what changed last; `summary.json` of the restore check holds that record for the slowest window of each scene and state. In the jobs that passed on hosted runners on 2026-11-30 that was 8 to 21 seconds on Linux, 7 to 57 on Windows, and 9 to 30 on macOS, with never more than five snapshots where they were counted, and three since split view is handed over with its icon. The time goes into taking snapshots, four browsers at once: on Windows usually 3 to 8 seconds each, and in the slowest case about 19 on average over three, both from before single snapshots were timed ([roadmap](../roadmap.md)). A window that fails leaves no record in `summary.json`, only its message in the job log.

The states every check runs in are `STATES` in `src/verify/states.ts`: default, compact density, and dark scheme. The restore check also runs `THEMED_STATES`, each in the scenes it names (`statesIn`): so far the default state with the built-in Alpenglow theme, in the idle window and with the URL bar's results open. The instrument check does not capture them twice, so noise in a themed state would show as a failure of the restore check, not as a pass. The scenes are `SCENES` in `src/firefox/scenes.ts` ([Firefox builds](firefox-builds.md)).

## The icons

`captureIcons` in `src/capture/icons.ts` starts one browser in one state and draws every SVG file of the build, as images of 48 by 48 pixels in the browser window, with colours of their own for what an icon takes from its surroundings. It records the pixels of what asks for the Nova pref, since the restore draws that anew, and a hash of anything else. `captureFiles` does the same for a folder of files and `captureUrls` for a list of URLs, both with pixels of everything; each fails if the browser is not in the state asked for. This is the one thing measured in pixels ([verification by measurement](../decisions/measured-verification.md)), and two builds' drawings are compared only as one browser draws them: the restore check draws 161's Proton drawings in 162.0 ([restore check](restore-check.md)).

`askAboutIcons` asks one browser several of these things at once, so that a build is not started once for each: it draws URLs and the files of several folders, each served under a `resource://` host of its own; loads image URLs (`loadImages`); reads the text of every SVG file in the archives (`readSvgTexts`); and follows URLs to where they lead in the archives (`placesOf`). `loadImages` tells whether an image loads by whether it decodes with a size above nothing, since a failed image still shows a broken-image sign in the window. How much it draws needs two counts: pixels that are not white in the window on white, and pixels that are not transparent when drawn alone on a transparent canvas. A picture that is white on white shows only in the second, and some animated files only in the first. On Linux this told every one of the 288 image URLs of a trial restore for 162.0 that loads from every one that does not, in about 0.3 seconds in a running browser (tested 2026-12-09).

- **Which files:** all those in the build's two `omni.ja` archives, read in the browser, so that the list does not depend on where icons are used. The archives' chrome manifests say which URL each has; on Linux every URL was found to lead to the file it stands for.
- **They are repeatable and complete.** `npm run verify:reference` draws them on Proton twice, at once, and requires the same drawings (`checkIconsRepeatable`) and exactly the files recorded in `reference/161.0/<system>/icons.txt`, with which of them ask for the Nova pref.
- **What is drawn beside them:** an icon by `page-icon:`, where Firefox gives its default one; icons by other URLs than the manifests give; three of Firefox's icons in a web page, which runs in another process; and four things the rules must leave alone, the page's own SVG and HTML with the icons' class names, a copy of an icon of Firefox in it, and a site's icon with one of them. The URLs are 161's: from 162 a web page may no longer show icons by `chrome://global/skin/` (tested).
- **Unsteady files.** A file that moves, or that holds a raster picture, is marked by its text, and the check compares it with nothing. Firefox decodes such a picture when it can, and two files of this kind came out in two ways in unchanged browsers. Without the 21 marked files, 48 captures, taken four at once, were identical (Linux, tested).

## Differences

`compareCaptures` in `src/compare/compare.ts` is a pure function from two captures to the elements and properties only one of them has and a flat list of differences. The unit of a difference is one element and one name: a property, or one of `box.x`, `box.y`, `box.width`, `box.height`.

Between two builds a key can name two different elements: an element that one build inserts shifts the positions of the same-tag siblings after it. `unpairedAcrossBuilds` lists the keys that a comparison of two builds must therefore not pair:

- a positional key whose two hints differ;
- in a group of same-tag siblings whose size differs, every sibling from the first position whose hints differ. A sibling before that stays paired only while no sibling at or after that position shares its hint in either build, since the insertion could otherwise be in front of it. With hints that are all alike, or only tag names, the whole group is unpaired;
- every key inside an unpaired one, through `/` or `>>`, and its pseudo-elements.

A key made from an id is never unpaired by its hint; one whose tag changed is listed as retagged. A build's own version in a hint, as in a link to its support pages, is left out. A hint beside the keys, rather than keys made from attributes, was chosen so that every recorded list, sentinel, and key named in an accepted difference stays valid.

Proton and Nova may label the same element with another l10n id, so between Proton in 161 and the target a differing hint does not always mean another element. The caller may therefore keep a key paired whose two hints it knows. `assessTarget` calls `unpairedAcrossBuilds` on 161 with Nova against the target, with no such keys ([restore check](restore-check.md)).

Between 161 with Nova off and 162.0, in every state on Linux, it unpairs 10 keys in the idle window, the URL bar's results, and the sidebar, and 12 in split view (tested 2026-12-09, on that day's captures): `#main-window/head:1/link:61` to `link:70`, and in split view, which has two more links, to `link:72`. 162 inserts `preview/widgets.ftl` at position 61. Before the version was left out of hints, the link in the private browsing panel, whose `href` holds the version, was unpaired too, although it is the same element. Without the known pair below, so is the header of the search-mode switcher's list.

Two buttons of the downloads panel, keyed by their ids, were retagged from `button` to `moz-button`. The nine swatch labels of the tab-group editor and the group that holds them, ten keys where Nova differs from Proton in 161, are not in 162 under their keys at all.

Reports count an element's own differences (`ownDifferences`): those it does not inherit and that do not merely follow its text colour. The checks compare every difference, except that the restore check asks only for an element's own differences when it decides whether something Nova changed was left unrestored, and its [direct check](restore-check.md#the-direct-check) judges only own differences, so that an accepted difference also takes what follows from it.

### Across builds

`compareAcrossBuilds` in `src/compare/across.ts` compares a capture of 161 with one of the target as `compareCaptures` does, apart from what is known to be the same thing under another name. The table of what is known is in `src/verify/renames.ts`, and each row names the target versions it holds for:

- **`VALUE_RENAMES`:** a computed keyword the target spells otherwise. A difference that is exactly the old spelling against the new one, on that property, is left out. In 162.0 `position-visibility: anchors-visible` became `anchor-visible`. It is the initial value, so it alone made 1,528 of the elements paired in the idle window differ (Linux, default state, tested 2026-12-09).
- **`PROPERTY_CHANGES`:** a property the target names otherwise, compared under 161's name where only 161 records the old name and only the target the new one. There are none so far.
- **`MAY_PAIR`:** a key whose two hints, both given, name the same element, so that it and what is inside it stay paired and judged. The header of the search-mode switcher's list is `urlbar-searchmode-popup-one-off-header` under Proton and `urlbar-searchmode-popup-header` under Nova.

It also lists the keys that `unpairedAcrossBuilds` unpairs as only in each capture, and compares nothing on them. And it leaves out a difference that goes away once each URL of the target in the moved-URL pairs it is given, each a target URL with the 161 URL it stands for, is read as 161's. A target URL given twice is refused. In 162.0 `#picture-in-picture-button-icon` draws `picture-in-picture-open.svg` from `resource://content-accessible/media/` instead of `chrome://global/skin/media/` (Linux, tested 2026-12-09). It returns the comparison, with the properties only one build records, apart from the unpaired keys and the rows and moved URLs it used.

Each rename is checked against the builds: `renameProbe` declares both spellings in a running browser and reads what it makes of them, and `checkRenames` requires that 161 computes the old spelling as declared and that the target reads the old spelling as the new one and computes it. Reading the declaration tells a rename from a keyword the target dropped, whose declaration would leave the initial value. `staleRenames` names every row for the run's version that no comparison of the run used. The instrument check runs all three ([below](#the-instrument-check)). The restore check's [direct check](restore-check.md#the-direct-check) compares through `compareAcrossBuilds` too, with the moved URLs whose target URL loads, and applies `staleRenames` to its own comparisons.

## The instrument check

In the idle window, `npm run verify:reference` captures Proton in 161.0 twice in each state, takes the first of the target's two captures of that state (below), and requires (`src/verify/instrument.ts`):

- **Repeatability:** the two captures of Proton are identical.
- **Sensitivity:** the target, 162.0 as it runs, differs from Proton in the sentinels, one known difference per kind of measurement: shape (the selected tab's corner radius), size inside a shadow tree (the tab close button), geometry (the selected tab's height), and paint (the shadow around the page). They are compared across the builds (`targetScope`: `compareAcrossBuilds` with the known changes and no moved URLs), and a sentinel whose key the two builds may not pair fails, as does a target of 161.0 or one that could not be captured. They were chosen from the differences Nova makes in 161.0 in all three states on all three systems; against 162.0 each was found with the same values on Linux (2026-12-09). 161.0 with Nova on is no longer captured.
- **Completeness:** Proton's element keys, those of pseudo-elements included, and properties are exactly those recorded in `reference/161.0/<system>/elements.txt` and `properties.txt`. The lists are complete, so they also catch a pinned build whose UI changed.
- **Known changes:** one browser of 161.0 with Nova off and one of 162.0 read the renames for 162.0 at once (`knownQuestions`, `renameProbe`), and `checkKnown` requires that each holds (`checkRenames`) and that the idle window's comparisons of the three states used every row of `src/verify/renames.ts` for 162.0 (`staleRenames`). Their readings go into `summary.json` under `known`. A probe that fails is a problem with its message, and the run goes on with no readings, which `checkRenames` fails as answers missing (tested on Linux by making the probe of 162.0 throw).

`out/reference/scope-<state>.json` holds how the target differs from Proton in that state, compared across the builds: the elements and properties only one has, the own differences, the unpaired and retagged keys, and the known rows used. `summary.json` counts them per state under `targetDiffersFromProton`.

In every other scene it captures Proton twice in each state, with both browsers running at once, and requires the two captures to be identical (`checkRepeatable`). The second capture enters the scene by its other way where it has one (`openOtherwise`), so that whatever depends on how the scene came about differs every time, and not only when two browsers happen to differ. When they differ, `out/reference/noise-<scene>-<state>.json` holds every element and property only one capture has and every differing value. The sentinels and the recorded lists are those of the idle window only: their keys name where elements are in that window. That a scene really shows what it claims is the scene's own duty when it opens.

Of the target build, 162.0 ([Firefox builds](firefox-builds.md)), it asks besides the sentinels only what needs nothing recorded about it: no lists are recorded for 162. In the idle window and every scene, in each state, it captures the target twice with Nova on, both browsers at once and the second by the scene's other way, and requires the two to be identical (`checkRepeatable`), both to be of the pinned version, and their window to be the size of Proton's in 161 (`checkTargetBuild`). When the two differ, `out/reference/noise-target-<scene>-<state>.json` holds what differs. A pair that fails, as when a scene does not open in the target, is a problem with its message, and the other pairs still run and `summary.json` is still written (tested on Linux by making one scene throw). `summary.json` holds the target's version, its build ID, its element counts per scene and state, and the slowest of its captures to settle.

The lists recorded with that command are the elements, the properties, and the SVG files. Refresh them with `npm run verify:reference -- --update-reference` only for a deliberate change to what is captured, never to make a failing check pass. That command records this system's lists; the Windows and macOS lists can only come from the Reference workflow's report artifacts.

A rule of this check is proven as one of the restore check is ([restore check](restore-check.md)). On Linux the check failed in each state with the target's tab radius set to Proton's 8px, and failed with the rename's new spelling mistyped, both as a rename 162.0 does not bear out and as a stale row (2026-12-09).

## What is known about the instrument

On hosted runners with the 161.0 release (observed 2026-11-29):

- **Ids that Firefox counts up are not identity.** The URL bar's list gives a row the next number of a counter each time it updates the row (`getUniqueId` in `UrlbarView.mjs`), so the same row is `urlbarView-row-2` in one browser and `urlbarView-row-13` in another, depending on how the results came in. Keys built on those ids made two Reference runs fail on an unchanged check, once on macOS and once on Windows, and never on Linux; an extra search before the capture reproduced it there, changing 159 keys and no value (tested). Such ids are now left out of keys, and the instrument check's second capture of that scene searches twice, which fails on every system when such an id is used in a key (tested on Linux by putting them back). When two captures of one scene hold different elements and no differing value, look for another id of this kind.
- Two captures of Proton were identical in all three states on all three systems, and a settled window stayed identical for a further 75 seconds in both designs. Six browsers running at once on one Linux machine also gave identical captures (reported). The hosted Ubuntu runner produced the same lists and counts as a CachyOS desktop.
- How much Nova changes in 161.0, as elements with differences of their own, with all differing elements in brackets, from before pseudo-elements were recorded:

  | System | Elements | Default | Compact | Dark |
  |---|---|---|---|---|
  | Linux | 2,250 | 283 (314) | 318 (349) | 279 (287) |
  | Windows | 2,249 | 362 (1,559) | 394 (1,559) | 354 (1,559) |
  | macOS | 2,310 | 378 (1,620) | 384 (1,620) | 370 (1,620) |

- Nova changes inherited colours on Windows and macOS but not on Linux: there the accent colour and the text colour differ on the root, which every element below inherits. Work checked on Linux alone will not surface the colour restore.
- How much 162.0 differs from Proton in 161.0, compared across the builds, on Linux with pseudo-elements (2026-12-09): 280 (314) elements in the default state, 315 (349) compact, and 276 (285) dark, of 2,318; in each state 10 keys are unpaired, 47 elements are only in Proton and 40 only in 162.0.
- The instrument check took 141 seconds and started 52 browsers on a Linux desktop, where the target's windows settled within 2.6 seconds (2026-12-09). The target's two captures per scene and state took about 60 of them, measured earlier that day when 161.0 with Nova on was still captured. How long the checks take on hosted runners is in [automation](automation.md).

## Limits

- **Only a few scenes of the main window.** In the idle window, 689 of the 2,250 captured elements on Linux, not counting pseudo-elements, have no computed style: the content of closed menus and panels. The other scenes open the URL bar's results, a notification bar in split view, and the sidebar. Comparisons say nothing about anything else that is closed, nor about hover and active states, the customise view, vertical tabs, or other windows.
- **Pseudo-elements have no box.** A capture records their computed style only, not where they are drawn. Pseudo-elements other than `::before` and `::after`, such as `::marker` and `::placeholder`, are not recorded.
- **Keys count positions,** so an element inserted in another version shifts its same-tag siblings. A comparison of two builds unpairs such keys by their hints (above), but cannot see an element removed and another inserted in a same-tag group that keeps its size, where the hints show only the tag or repeat: the two are compared as one element. Nor does a differing hint unpair the keys around it: if a build ordered the URL bar's results differently, only the icon of each result, whose hint holds its `src`, would be unpaired, and the result and its other children, whose hints show only the tag, would stay paired with another result. In the idle window of 161 with Nova on Linux, 535 of the 917 elements keyed by position have only their tag as hint, and 139 share their hint with a same-tag sibling (tested 2026-12-09). The id-less `key` children of `#mainKeyset` already sit at different positions on Linux and Windows, which is harmless only because systems are never compared with each other. The same key scheme matched 98% of elements from 161 to 163 (reported).
- **The automation indicator is measured too.** `#remote-control-box` inside `#urlbar` exists only under automation, and Nova resizes it from 28 to 24 px, so it appears among Nova's differences (reported). Whether automation changes anything else about `#urlbar`'s computed styles or geometry is unknown, and no workaround was tested: a URL-bar measurement describes the URL bar under automation.
- **Headless only.** A headed run under Xvfb differed from headless (no `customtitlebar`, a generic 16 px font), but the set of Nova-against-Proton differences was nearly the same: one extra element (reported, Linux). Whether headless matches a real window on Windows and macOS is unchecked.
- **Icons are drawn file by file,** not where they are used, and only those that come as SVG files ([restore check](restore-check.md)).
