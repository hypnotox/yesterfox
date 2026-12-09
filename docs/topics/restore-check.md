---
type: Project Topic
title: Restore check
description: What npm run verify:restore enforces on the generated restore in each scene and state and on the icons, what its reports hold, the results, and what the check cannot see; read before changing the check, its lists of known and unrestored differences, or relying on a pass.
paths:
  - 'src/verify/restore.ts'
  - 'src/verify/loaded.ts'
  - 'src/verify/icons.ts'
  - 'src/verify/accepted.ts'
  - 'src/verify/discovery.ts'
  - 'src/verify/target.ts'
  - 'src/verify-restore.ts'
  - 'tests/verify/restore.test.ts'
  - 'tests/verify/loaded.test.ts'
  - 'tests/verify/icons.test.ts'
  - 'tests/verify/accepted.test.ts'
  - 'tests/verify/discovery.test.ts'
  - 'tests/verify/target.test.ts'
---

# Restore check

`npm run verify:restore` (`src/verify-restore.ts`) generates the restore from the pinned build on this system, installs it there, and judges what it does; it also installs the target, 162.0, judges the icons there, and reports what the target's own stylesheets hold that the restore was not made for. It takes about three minutes on a Linux desktop. The reference build is the one place where Nova is the only thing that differs from Proton. The comparisons and their names are defined in [verification by measurement](../decisions/measured-verification.md).

## What is enforced

Once, with Nova and the restore (`src/verify/loaded.ts`):

- **Firefox loaded every declaration as written.** For each longhand property and each token, the number of blocks of declarations that declare it must be the same in the written stylesheet and in what Firefox parsed from `userChrome.css`. This caught a selector that Firefox rejected on Windows only.

Once, on the icons, in the default state (`assessIcons` in `src/verify/icons.ts`), from four drawings of every SVG file of the build and of what is listed beside them (Proton and Nova, each with and without the restore; [measurement](measurement.md)):

- **Nova with the restore draws everything as Proton does, and Proton with the restore draws it as without.** An icon that asks for the pref is drawn anew and may be off by at most 40 of 255 in any colour of any pixel, never by more than half of what Nova changes, and in no more than 10 of its 2304 pixels by more than 16 (`isOff`); everything else must be identical. The tag icon has a bound of its own, in `LACK_SOMETHING_FAINT`, since it is a claim to users; add an entry only with the reason and to the list in the [project topic](project.md). Files that are not drawn the same each time are left out. What is listed beside the files includes other URLs of a file, a copy of an icon of Firefox in a web page, a web page's own content, and a site's own icon, so that a rule that reaches too far, or not far enough, fails here.
- **Everything that asks for the pref is measured.** It has to look different with Nova, or the drawing may have measured nothing, and it may not be one of the files left out. `MAY_LOOK_ALIKE` lists the one file whose two drawings differ by less than shows.
- **Nothing else looks different with Nova.**
- **Everything could be drawn,** and what is a site's own shows.

- **The same holds with Proton's drawings gone** (`checkStripped`): the files that ask for the pref are written anew without Proton's drawing, flattened as Mozilla has done with some, and drawn by the rules derived for them. They must look like Nova's without the restore and like Proton's with it. A restore that only shows the drawing that Firefox still has passes everything above and fails here.

One state is enough: the document that an icon is knows nothing of the window's density. Five files that ask for the pref name a colour by scheme (`light-dark()`), only as what to use without a colour from the surroundings, which is not drawn.

Once more on the icons, in the target, after every scene (`checkTargetIcons`), with Nova on, which the target cannot turn off. Proton's drawing there is the 161 file with Proton's drawing alone in it (`protonOnly`), drawn by the target, so that both builds' files are drawn by one browser. The target draws the URLs it has for each of 161's icons, found by `locateIcons` ([restore generation](restore-generation.md)), and the files that 161 has neither at their path nor with their bytes, without the restore and with it. A target URL is paired with 161's file through where the file was found, never by name, since some files moved. It fails:

- **(i)** where the target asks for an icon by a URL that `userContent.css` does not name, or one that does not load in the target;
- **(ii)** where the restore does not draw Proton's icon at a target URL, by the tolerance above (`isOff`);
- **(iii)** where the target draws an icon as Proton without the restore, apart from `MAY_LOOK_ALIKE`, so that nothing was measured;
- **(iv)** where a file of the target asks for the pref and is none of 161's icons as found;
- **(v)** where the restore changes a file that 161 does not have, unless it is not drawn the same each time;
- where the target draws nothing of Proton's drawing alone, so that (ii) and (iii) would compare with nothing;
- and where 161 draws Proton's drawing alone in its file otherwise than the file with Proton showing, which is what lets the one stand in for the other.

Tried on Linux (2026-12-09), each fails: a restore that names only 161's URLs, (i) and (ii) for the five moved files; locating without the bytes, which the generator refuses for those five files, and with that refusal also removed, (iv); an icon given a URL that does not load, (i); and a rule for `put-tab-back-16.svg`, which is new in 162.0, (v).

In each scene of `SCENES` ([Firefox builds](firefox-builds.md)) and each of its states (`statesIn` in `src/verify/states.ts`), from four captures taken at once (Proton and Nova, each with and without the restore; `assessRestore` in `src/verify/restore.ts`). The states are the three of every check, and in the idle window and with the URL bar's results open also the default state with the built-in Alpenglow theme ([measurement](measurement.md)):

- **The restore changes nothing on Proton.**
- **Every token has Proton's value on every element,** on Proton and on Nova alike. The captures record every token the restore bears on, asked for by name. This is what catches a wrong restore whose effect is not visible in the captured scenes.
- **The known differences are put back:** `RESTORED_IN` lists them for each scene. In the idle window they are `RESTORED`, the four sentinels of the instrument check; the page shadow is the one that only the property part restores. Every other scene also has one that shows only while the scene is open (the height of the URL bar's field above its results, the border of the notification bar, the close button in the open sidebar's header), so a scene that has quietly fallen back to the idle window fails. A scene without an entry is refused.
- **Everything else Nova changes is put back,** except what an accepted difference takes: the placing of the icon of a notification bar and the box around it.
- **The restore changes nothing that Nova had not.**
- **The restore adds and removes no element,** and Proton and Nova with the restore have the same elements except inside the parts left to Nova, where Nova's script builds others.
- **The parts left to Nova are as Nova has them.** Elements inside a part listed in `src/generate/structure.ts` are marked in the captures and exempt from everything else above. With the restore they must have Nova's tokens, and on Nova their standard properties and boxes must be Nova's, with three exceptions that follow from the Proton-shaped surroundings. On every element of the part, where it is and how wide (`FOLLOWS_SURROUNDINGS`) may differ. So may what an element merely inherits, such as the text and accent colour that the restore puts back on the root element on Windows and macOS. And an element's text colour follows the surroundings where the element it inherits from has another text colour too, and so on up to and including the first element outside the part, since Nova works some text colours out from the inherited one; on such an element any property whose two values are each one colour may differ, text colour included, since a paint worked out from the text colour cannot be told from another change of colour. On Proton with the restore such a part is compared with nothing: it has Nova's tokens under Proton's rules there, which no user sees.

**Installed themes keep their colours** through the first rule: in the Alpenglow state all four browsers show the theme, so Proton there is the theme as users had it, and a restore that takes a colour from it changes Proton. A capture fails unless the window shows the theme asked for, so a theme that did not come cannot pass as one that did. Tried on Linux (2026-12-09): with the token part's rules on the root element not giving way to its own style, as before, the Alpenglow state failed in both scenes, among other things as "The restore changes Proton itself", while every other state passed; giving way everywhere but in the reset of what is handed back to the results list failed it as "In a part of the window that is left to Nova, tokens differ from Nova's"; and a browser whose theme was not enabled failed its capture. A target is to be checked in the same states, as the target with the theme against the target with the restore and the theme; that check is not built ([roadmap](../roadmap.md)).

When adding or changing a rule of the check, prove that it fails: break the generator, and separately break what is measured, for the icons by cutting the list of what is drawn and by making drawings blank. Each must fail `verify:restore` or `verify:reference`; a cut list fails only the latter. A check of the icons once passed both ways. Choose what is measured by every way a thing is reached (for an icon: URL scheme, another URL of the same file, process, document), not only by listing files, and from another source than the generator's: the icon check drew files by the URL that the generator wrote rules for, and passed while four icons that Firefox asks for by another stayed Nova's. Emptying a list of exceptions is neither: `BUILT_DIFFERENTLY` is read by the generator and the check alike, and emptying it once seemed to show that a scene catches broken result rows, when it only removed the mark with the part. And a rule about colours is not proven on Linux, where Nova leaves the inherited colours alone; read the other systems' `problems-*.json` after the first push, all of it, before changing the rule again.

## What the target's stylesheets hold

`discover` in `src/verify/discovery.ts` reads the stylesheets that the target's window loads in every scene, with Nova on, and compares them with 161's, from which the restore is derived. The target's sheets are read for this only, never by the generator. The result is `target-162.0/discovery.json`, with its counts in `summary.json` as `discoveryInTarget`. It is never a problem ([later targets](../decisions/later-targets.md)): it shows what the restore was not made for, and the captures show what that does. It lists:

- **Nova rules (`novaRules`):** declarations that hold only with Nova in the target and that 161 does not have with Nova as written, by sheet, selector, and property: new ones, and ones whose value changed.
- **Declarations outside the pref block (`outOfPrefBlock`):** declarations that hold whatever the pref says in the target, on a selector and property that 161 declares, with none of 161's Proton values there, in a rule where 161 has something under the pref. These are Nova's declarations moved out of their pref block, and declarations changed beside Nova's.
- **Kinds of element gone (`kindsGone`):** kinds of element that 161's window holds and the target's does not, with 161's selectors that name them among those the restore may write (of every declaration that depends on the pref, and of Proton's for a property or token that one of those sets), as when the target renamed a kind.

Each declaration listed says whether the restore may reach it all the same (`restoreReaches`): whether 161 has a declaration of the property that depends on the pref, in any sheet, on one of the selectors of the declaration's rule, which the restore undoes or states again. That is a guess from 161's declarations, not read from the written restore, and it can be wrong both ways: the restore leaves some of those declarations out, so a declaration said to be reached may not be, and a selector that the target writes otherwise than 161 is not matched, so one said not to be reached may be.

In 162.0 on Linux (local run, 2026-12-09) it listed:

- 14 Nova rules. 13 are new, 10 of them properties and 3 tokens, among them `padding-inline-start: 0` on `#sidebar-box` in `sidebar.css`, which takes the left padding of the open sidebar away. One changed its value, a token on the notification bar's `:host(.infobar)`, the one said to be reached.
- 44 declarations outside the pref block. 32 are said to be reached. 24 of them are tab-group colour tokens that 162.0 declares with Nova's values whatever the pref says. The other 8 are the `--tab-group-*-invert` tokens, whose values 162.0 changed outside any pref block on `:root, :host`; 161 states Proton's under the pref on `:root` in `tabs.css`, and the written restore sets them on the document root. Of the 12 said not to be reached, 8 are the `--tab-group-*-text-invert` tokens, which 162.0 also changed outside any pref block; the written restore sets them only inside the URL bar's results (`:root :is(.urlbarView)`).
- One kind of element gone, `split-view-footer`, named by 7 of 161's selectors that the restore may write; 162.0 has an `address-footer` there.

Windows and macOS are to be read from the Reference run. Tried in the unit test: with Nova's declaration taken out of 161's sheets, so that the restore no longer undoes it, discovery lists the target's copy of it.

## On a target

`assessTarget` in `src/verify/target.ts` judges the restore derived from 161 on a later build, the target, from four captures of one scene and state: Proton and Nova of 161, and the target without and with the restore ([later targets](../decisions/later-targets.md)). `npm run verify:restore` does not run it yet ([roadmap](../roadmap.md)). It compares standard properties and boxes outside the parts left to Nova, as sets of element key and property:

- S, what Nova changes: Proton against Nova, both of 161, outside the parts that 161 leaves to Nova;
- D, drift: Nova against the target;
- A, what still differs: Proton against the target with the restore;
- E, what the restore changes: the target without and with it.

Keys that may name different elements in the two builds (`unpairedAcrossBuilds`, [measurement](measurement.md)) are never compared across them. The check fails where:

- **(a)** the restore adds or removes an element or property on the target;
- **(b)** inside a part left to Nova, a token differs from the target's;
- **(c)** inside such a part, the restore changes more than follows from the surroundings, as on 161 but against the target;
- **(d)** something in A∩S is not taken by a `notRestored` entry: the restore does not put back what Nova changes;
- **(e)** something is in A∩E but not in S: the restore changes what Nova had not, to a value that is not Proton's. A `perspective-origin` or `transform-origin` is not one where the element's box size differs both between Proton and the target with the restore and between the target without and with it: it follows the box, which is judged by itself. A box that only drifted does not explain an origin that the restore changes. Putting Proton's value back over drift is not one either;
- **(f)** something in S cannot be judged on the target and no `gone` entry takes it: its element is missing from either target capture, cannot be paired, or is marked as left to Nova only in the target, or the target does not record the property;
- **(g)** a known difference of `RESTORED_IN` is missing on the target or unpaired, is not in S, has the same value on Proton and the target, or is not put back; or where the sentinel names Proton's value, the target with the restore has another;
- **(h)** the four captures have different window sizes;
- **(i)** Proton or Nova has marked parts and either target capture has none, so the mark no longer finds them;
- **(j)** drift is Nova-new: it is in D∩A, not in S or E, on a property that a target rule under a Nova-on condition sets on that element (`novaDeclared`, which the caller supplies), and no `novaNew` entry takes it. This is a problem when `gateNovaNew` is on, which it is unless the caller turns it off ([later targets](../decisions/later-targets.md)); either way such drift is returned, and `novaNew` entries are asked about, so the stale rule holds for them.

It reports, without failing: drift (D grouped by property and both values, with counts and the first keys; elements and properties only one build has; the unpaired keys, resized groups, and retagged ids), what the restore puts back to Proton's value over drift (E∩D minus A), what the restore changes where nothing compares it with Proton (E on elements outside the parts left to Nova that Proton lacks or that cannot be paired, or in properties Proton lacks: `restoredUnjudged`, for a hand review and as evidence for `gone` entries), and tokens that differ between Proton and the target with the restore. Two requirements of the check on 161 are left out on purpose. The target with the restore may have other elements and properties than Proton, since the target adds and removes its own; what Nova changes on them is unjudged (f). And its tokens may differ from Proton's: tokens are compared only within the reference build ([verification by measurement](../decisions/measured-verification.md)), where the same restore's tokens are checked.

Tried with unit tests (`tests/verify/target.test.ts`): each rule has a case, and each of 26 changes to the code that removes or weakens a rule or a report fails at least one of them. Replayed on Linux captures of 161.0 and 162.0 in the four scenes (2026-12-09, default state; compact and dark from an earlier set of captures agree), the restore derived from 161 fails on 162.0 with:

- (b) in every scene: inside the URL bar's results, the restore states 161's Nova values for the 16 `--tab-group-*-invert` and `--tab-group-*-text-invert` tokens, which 162.0 changed;
- (d) with the sidebar open: `#sidebar`, `#sidebar-box/stack:1`, `#sidebar-panel-header`, and its `>>/div:1`, 8 px wider; in split view: the notification's icon box `div:1` and its `img:1`, whose entries name only 161.0, and the two text spans;
- (f) in every scene: the tab-group editor's colour swatches, which the 162.0 captures do not have under 161's keys; in split view also the notification's button and the split-view footers, missing in the same way;
- no side effects (e) in any of the twelve scenes and states.

In split view, in each of the three states, the restore also changes 51 values on 162.0's elements that replace those (f) names, which no rule judges (`restoredUnjudged`): the notification's `moz-button:1` and its shadow tree (it widens from 89 to 97 px, and its corner radius, padding, and border colours change), and the `address-footer:1` subtrees (corner radius 12 to 8 px, and a 1 px shift).

Without the property part of the restore, (d) fails in every scene and so does the page shadow (g). With `novaDeclared` filled by hand for `#sidebar-box` from 162.0's `sidebar.css:845-849`, (j) fails on its `padding-left` with the sidebar open. The unpairing changes no problem in this replay: the keys it unpairs, the window's stylesheet links from the inserted one on and a link in the private-browsing panel, are not in S; without it, their drift counts as paired.

## Accepted differences

`ACCEPTED` in `src/verify/accepted.ts` lists what the check accepts as not put back ([later targets](../decisions/later-targets.md)). Each entry names an element's key and the properties or box names accepted on it, the systems, the exact pinned versions, and optionally the scenes, with a sentence for users, the reason, and the evidence. A difference is accepted only by an entry that applies to the system, build, and scene where it was found, on a property the entry names; another property of the same element still fails. Of the three kinds, the restore check on 161 asks only for `notRestored`; `gone` and `novaNew` are for a target.

- **An entry that matches nothing fails.** Every property of an entry that applies to this system and build, and is of a kind the run asks about, must have taken a difference in at least one scene and state of the run; one that took none is stale, because the entry no longer tells users the truth. This is also what keeps an entry from naming more systems than show the difference: the box of the notification icon moves on Windows and macOS and not on Linux, so it has entries of its own for those two systems.
- **An entry is a claim to users.** The entries are the published "not restorable" list ([project](project.md)): add one only with the reason and the evidence, never to make a check pass.

Tried on Linux (2026-12-09): an entry for an element that does not exist, and the Windows and macOS entry for the icon itself widened to Linux, each fail as stale; the entry for the box around the icon without one of its two properties fails split view as not put back on that property alone, and without the entry on both.

## Reports

In `out/restore/`: `summary.json` (counts per scene and state and every problem found; a problem that comes from comparing two captures names the first three of each kind of thing they differ in), `accepted-used.json` (for every accepted difference and the pinned version checked, whether the run could have matched it, which of its properties it matched, and which are stale), `problems-<scene>-<state>.json` (for each such problem which two captures were compared, every element and property only one of them has, and the differing values the problem is about as `a` in the first and `b` in the second, which for the parts left to Nova and for what is not put back are the elements' own differences; written only when there is such a problem), `remaining-<scene>-<state>.json` (what still differs, as elements' own differences, and side effects), `icons.json` (for every icon drawn, for Nova, the restore on Proton, and the restore on Nova, `most`, by how much the most different pixels are off from Proton, of 255, and `area`, how many are off noticeably, null where a drawing could not be compared by pixels), `stripped/` and `stripped-chrome/` (the files without Proton's drawing and their rules), `icons-target.json` (for the target: how many icons were found by path and which by bytes, the URLs the target added, the files that ask for the pref and were not found, what is off, and for every target URL how far the target and the restore in it are from Proton's drawing, for every icon how far its stand-in is from 161's Proton, and for every file new in the target how far the restore moves it), `proton-only/` (the stand-ins), `target-162.0/discovery.json` (what the target's stylesheets hold that the restore was not made for, above), `derivation.json` (what the generator could not carry over, left alone, or substituted), `probe.json`, and the `chrome/` folder itself.

## Results

On hosted runners with the 161.0 release (2026-11-29), as elements with differences of their own against Proton, with Nova alone and with the restore, in the default, compact, and dark states:

| System | Idle window | URL bar's results open | Split view with a notification bar | Sidebar open |
|---|---|---|---|---|
| Linux | 283, 318, 279 to 0, 0, 0 | 331, 366, 327 to 0, 0, 0 | 331, 364, 327 to 1, 1, 1 | 295, 331, 291 to 0, 0, 0 |
| Windows | 362, 394, 354 to 0, 0, 0 | 412, 444, 404 to 0, 0, 0 | 411, 441, 402 to 2, 2, 2 | 374, 407, 366 to 0, 0, 0 |
| macOS | 378, 384, 370 to 0, 0, 0 | 428, 434, 420 to 0, 0, 0 | 427, 431, 418 to 2, 2, 2 | 390, 397, 382 to 0, 0, 0 |

The first numbers count every element Nova changes, those in a part left to Nova included (57 of the 331 with the results open on Linux). The numbers after "to" leave such parts out, where the list of results stays Nova's altogether, with elements that Proton does not have. Outside them, what remains is what the accepted differences take. The restore changes nothing on Proton and moves no box that Nova had not moved. With the token part alone, 67 to 73 elements remained in the idle window on every system; before reserved colours were taken through style queries, the sidebar's 3 to 5. With Alpenglow, Nova changes 289 elements in the idle window and 337 with the results open, and with the restore none differ (Linux desktop, 2026-12-09); the other systems have not run it yet.

Nova draws 207 of the 1,154 SVG files differently on Linux, 208 of 1,156 on Windows (`menu-check.svg` as well), and 208 of 1,154 on macOS (`search-textbox.svg` as well); the restore leaves none off by more than the tolerance (hosted Linux, Windows, and macOS, and a local run, 2026-11-30). 21 are left out, none of which asks for the pref. Wrong versions of the rules each fail, tried on Linux: no rules, rules that only show or hide, without `chrome://` or `resource://` or `page-icon:` or the limit to them, the icon of every page, rules without a file's other URLs, every path in place of the first, the rest not hidden, an outline cut short, fill rules changed, paints inherited, paths of the wrong place, and an opacity that ignores the surroundings, of one icon or all.

In 162.0 on Linux (local run, 2026-12-09) all 208 icons of 161 were found, 203 by path and 5 by bytes, and so were all 202 files of 162.0 that ask for the pref. At the 218 URLs the target has for them the restore leaves none off by more than the tolerance, at most 33 of 255 in a pixel; the stand-in for Proton is drawn by 161 exactly as the file with Proton showing, for all 208; and the 7 files new in 162.0 look the same with the restore. Windows and macOS are to be read from the Reference run.

## What the check cannot see

- **What the restore costs.** Nothing measures how long it takes to load or restyle with it. Rules that told icons by what is in their files passed every check and made loading the icons thirty times slower, so measure it again when the way rules are matched changes.
- **An icon by a URL that no text file of the archives names in full.** The URLs that the check draws beside the files' own are a fixed list (`OTHER_ICONS`), and what the generator finds is not compared with anything. In the target the check draws the URLs that `locateIcons` found, the generator's own, and only (iv) and (v) look at the target's files from another side.
- **Whether an icon is the one Proton has in that place.** The icons are drawn file by file. Which file an element names in CSS is in its computed style and so in the captures, as far as they go. Which file an `<img>` names is not: an icon that a script chooses differently with Nova goes unseen, and is behaviour the restore cannot change. In one review on Linux the restored main window, with about 20 extra buttons and the bookmarks toolbar, showed no pixel that differs from Proton's (reported).
- **Colours inside a part left to Nova, on Windows and macOS.** Nearly every element of the results list has another text colour there than on Nova, inherited from the restored surroundings, so the third exception above lets any change of a text, background or border colour inside the list pass. On Linux the surroundings keep their text colour and no colour in the list may change: red rows injected into the stylesheet fail there (tested).
- **A scene shows little beyond itself.** Of the elements Nova changes with the URL bar's results open, only 8 outside the list differ in a way the idle window does not show; the scene reads no further stylesheet.
- **Only four scenes are captured** ([measurement](measurement.md)). The property rules are derived for every state of the window but checked in these. Every defect an independent review found was outside the idle window, which is why the URL-bar and split-view scenes exist: a notification bar in split view that lost its borders and background, an element in the open URL bar that an inline style should have hidden, and rows of the open URL bar's results broken into three lines. Put back one at a time on Linux, each fails its scene while the idle window passes: the first fails split view, and the broken rows fail the URL-bar scene whether the list is no longer left to Nova at all or only the property part reaches into it. The hidden element is now prevented twice, by leaving alike declarations be and by leaving the results to Nova, so undoing only the first of those goes unseen.
- **Numbers can hide a broken layout.** The broken result rows were first seen in a screenshot, not in the comparison of that time, where differing element keys hid them. Look at a screenshot of a scene before trusting its numbers, in all four variants.
- **The check passes for wrong generators.** The review mutated the generator 21 ways. Nine mutants gave the same counts as the right generator in the idle window: the colour group's replay dropped, either order of layers reversed, important layers below normal ones, no restriction to the document, no `@-moz-document`, and the replay of Firefox's important declarations, of shadow hosts, or of pseudo-elements dropped. Whether the newer scenes tell any of them apart has not been tried; unit tests cover them.
- **States measured once by that review and clean** for the property part, as changes to Proton, side effects, and values that are neither design's: app menu, pinned and grouped tabs, hover locks, customize mode; also the find bar and `(prefers-contrast)` for token values. With vertical tabs such values are inside `sidebar-main`, which was not probed. None of these states is in the check.
- **Other themes and states with one.** The check enables only Alpenglow, a static theme of the kind users install, in two scenes and the default state. Two static themes installed for a trial, one setting two colours and one setting 36, passed in the idle window, as did the built-in Light and Dark themes, which are no such theme: they set no tokens and only fix the colour scheme (tested on Linux, 2026-12-09); like every theme other than the default, they also turn the native look off (`forceNonNativeTheme` in `LightweightThemeConsumer.sys.mjs`). None of these is in the check.
- **States measured once by the review of the style queries and clean** on Linux, with the sidebar open, as nothing wrong that was right before and nothing changed on Proton: installed themes with and without sidebar colours, Alpenglow, the built-in dark theme, `prefers-contrast`, an inactive window, and `sidebar.revamp` on and off. Forced colours could not be brought about on Linux and are unmeasured, as is everything of this kind on Windows and macOS.
