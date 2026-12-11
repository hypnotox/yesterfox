---
type: Architecture Decision
title: Selectable parts of the restore
description: How the restore is offered as selectable parts, a Proton base that always applies, five areas of Proton shapes, and Proton icons, which the pipeline checks in every combination it offers and the visitor's browser assembles from checked files; the agent's design of the area parts, each stylesheet alone with its markers and check, built first as the look and the icons, and why exact parts per area were rejected; read before changing the parts, their checks, the markers, or the picker.
decision_status: pending
status: draft
---

# Decision: selectable parts of the restore

The owner decided on 2026-12-10 that visitors can choose parts of the restore, and that their browser assembles the download from finished files the pipeline checked ([distribution](distribution.md)). Later that day the owner chose which parts: a shared Proton base and five areas of Proton shapes, beside Proton icons. That choice and its checks are the owner's.

How the area parts are built and checked is the agent's design, recorded here on 2026-12-10; the owner has not confirmed its details, so the decision is pending until the owner accepts it. The owner told the agent to build it (2026-12-10) and raised L2's limit once it was built (2026-12-11); reading these as acceptance of the whole design would be the agent's reading, which it does not take, since the first came before the design and the second approved one limit. The pipeline builds and checks it, and passed on Linux, Windows, and macOS in Reference run 48671368487 (branch `o2-pipeline`, 2026-12-11) and, with the choices of one part removed, in Reference runs 48752977242, 48758132802, 48762201867, and 48768978373 (branch `o2-close`, 2026-12-11). The two parts built before them, "Proton look" and "Proton icons", were never released; their stylesheets and checks remain as described under [Each stylesheet alone](#each-stylesheet-alone-built-first-as-the-look-and-the-icons).

## The owner's decision (2026-12-10)

The checkboxes, in the order the site shows them:

| Label | What it holds | Id |
|---|---|---|
| Proton base | The whole token part of `userChrome.css`: Proton's colours for the whole window, and with them many of Proton's rounded corners and spacings. Included whenever an area is ticked. | `colours` |
| Tabs | Proton's shapes for the tab strip | `tabs` |
| Toolbars and window | Proton's shapes for the toolbars, the window frame, and whatever no other area holds | `window` |
| Address bar | Proton's shapes for the address bar and the search bar | `urlbar` |
| Sidebar | Proton's shapes for the sidebar | `sidebar` |
| Menus and panels | Proton's shapes for menus, panels, and tooltips | `menus` |
| Proton icons | `userContent.css`, Proton's icons | `icons` |

- **The labels are the owner's.** The base was first called "Proton colours". Measured, it also brings many of Proton's corners and spacings, and leaves some text, border, and fill colours to the areas, so the owner named it "Proton base" (2026-12-10). The ids are the code's and do not change with a label.
- **The checks the owner set:**
  - in each combination, the ticked areas equal the whole restore;
  - the base equals the whole restore's tokens everywhere;
  - restyling speed is measured in CI on all three systems.
- **The agent's reading of those checks** (2026-12-10, not confirmed by the owner): resolved layout values that follow a neighbouring area's size are excused in a ticked area, and start-up and size have limits too, measured the same way.
- **Every choice offered is checked,** as [distribution](distribution.md) states: every `userChrome.css` the site can serve is judged in the target.
- **Three prebuilt zips** were an open question while only the look and the icons were offered: the site could link three whole zips and pick one with CSS `:has()`, with no script. The owner's choice of areas makes 65 zips per system and version, which the visitor's browser assembles, so the question is answered.

## Why a shared base

Exact parts per area failed the limits ([below](#rejected-exact-parts-per-area)): each part restated the tokens for its own area, and the scope rules and the bulk cost too much. A second spike tried a base that always applies, unscoped, with parts that hold only Proton's property rules for their area (Linux, 162.0, 2026-12-10):

| Limit | Must hold | Measured |
|---|---|---|
| L1 correctness, adapted | ticked areas equal the whole restore; tokens equal the whole restore's everywhere | 0 cells in idle default and compact. In the sidebar scene 4 `grid-template-columns` cells and 1 `grid-template-rows` cell differ, which follow the size of an unticked neighbour |
| L2 restyle, toggling density | worst all-but-one at most 2.0 times the whole restore | 1.89 and 1.98 times, in two sessions |
| L3 changing a custom property on the root | all parts at most 2.0 times the whole restore | 2.20 times as built; 0.99 times without the shadow-tree copies of subjects never found in a shadow tree |
| L4 start, to the first snapshot | worst all-but-one at most 2 s more than the whole restore | 964 ms more |
| L5 size | each part at most 3.5 MB, worst all-but-one at most 12 MB | largest part 1.25 MB, worst all-but-one 4.41 MB |

- **Locating the rules:** the property part's 3,721 subjects were located in the target in the four scenes. 907 match no element and stayed in every part; 238 were found only under the URL bar's results list, which the restore leaves to Nova. The locate pass as built, with the roots below, gives 930 and 218 on Linux, 209 of the 930 dead.
- **The base alone is most of the restore.** In the idle window it gives Proton's value for 1,081 of the 1,577 standard cells the whole restore changes (69%); 493 keep Nova's value and 3 take a value neither has. Measured on all three systems before the build (layout aside), it gives 68.5% on Linux (39.9% of colours, 86.3% of other values) and 99.2% on Windows and macOS (99.9% of colours, 88.3% of other values): there the tokens also change Nova's default text colour and `accent-color`, which about 1,200 to 1,700 elements per colour property inherit, so the whole restore changes 17,562 and 18,592 cells instead of Linux's 1,577. A share for users is true only per system or as that range with its reason. Of the layout cells, 131 reach Proton, 77 keep Nova, and 55 on 25 elements land between the two: the tab is 34 px high, against Nova's 30 and Proton's 36.
- **What the base leaves:** an unticked area keeps Nova's layout under Proton's colours, corners, and spacings, so it looks like neither design; and some of its text, border, and fill colours stay unlike Proton's, because they come from property rules, not tokens. In screenshots the base alone looked close to the whole restore in the idle window, and the open sidebar read as Nova's in Proton's colours.
- **What the spike left thin:** L2's margin, and Windows and macOS, which it did not measure. The design below measures both before the parts are built.

## Design of the area parts (agent, pending)

The agent's design, 2026-12-10, built and checked on all three systems on 2026-12-11, and pending until the owner accepts it. Its limits and the rule that chooses the pruning were fixed before anything was built.

### Files and what the site serves

Each system's restore of a target gets a `parts/` folder beside `chrome/`:

- `head.userChrome.css`: the header, every `@namespace`, one `@layer` statement in the whole restore's order, the area layer that sets `--yesterfox-area` on each area's roots, and the head's marker.
- `colours.userChrome.css`: the whole restore's token part byte for byte, plus its marker.
- One file per area: that area's property rules, contained and pruned, plus its marker. An area file holds only `@-moz-document` and `@layer` blocks.

The site serves the whole restore's `userChrome.css` when every area is ticked, an empty sheet when neither the base nor an area is, and otherwise the head, the base, and the ticked areas joined in the order of the table above. `userContent.css` is whole when "Proton icons" is ticked and empty otherwise, and nothing ticked is refused. That makes 33 sheets and 65 zips per system and version. Combinations are judged with an empty `userContent.css`: the check of `userChrome.css` alone showed on all three systems that `userContent.css` leaves the captured window unchanged, so the icons are checked apart.

### Containment

- **Vertical tabs belong to Tabs** (the owner's decision, 2026-12-10), although 162 builds them inside the sidebar's container: a visitor reads "Tabs" as every tab strip. No scene shows vertical tabs, so their part of the restore is not judged.
- **Roots:** window is `:root`, the catch-all. Tabs: `#TabsToolbar` and `#vertical-tabs`. Address bar: `#urlbar-container` and `#search-container`. Sidebar: `#sidebar-box`, `#sidebar-container`, `#sidebar-splitter`, and `#sidebar-launcher-splitter`. Menus: `menupopup`, `panel`, `panelview`, `popupnotification`, `tooltip`, and `#mainPopupSet`. An element belongs to its innermost root. Nothing inside the URL bar's results list is a root, and every area leaves the list out.
- **Rules for the document** are limited to their area's elements by a `:where()` selector that names the area's roots and leaves out the roots of other areas nested inside them.
- **Rules for a shadow tree** cannot see the area from inside it. Each keeps a copy limited to the area, and a copy gated by `@container style(--yesterfox-area: <id>)` only where its subject was found inside a shadow tree in that area. Gates cost restyle time (L3), so they are kept only where needed.
- **The base is not scoped:** the tokens are shared by every area.

### Pruning

An area keeps the subjects located in it. Subjects located nowhere stay in every area. The policy is chosen by measurement on all three systems before the pipeline is built, by a rule fixed in advance:

- **P2s, the default:** drop subjects that name `urlbarView`, which only the results list holds (209 of the 930 located nowhere on Linux as built), and keep a gated copy of the unlocated shadow-tree subjects in every area. A check asserts in every scene that no element outside the results list names `urlbarView`.
- **P2:** the same without those gated copies, taken only if P2s misses the target and P2 meets it. The gap is then published.
- **Otherwise the owner chooses:** routing the subjects located nowhere to one area, raising the limit, or fewer areas.

The target is that L2 and L3 of the worst all-but-one stay at most 1.8 times the whole restore on all three systems, a margin below the 2.0 limit.

**Chosen: P2s**, by that rule, from a run that was never merged (Reference run 48644344840, two attempts, 162.0, 2026-12-10), with the medians of five paired rounds of the worst all-but-one:

| | Linux | Windows | macOS |
|---|---|---|---|
| L2 | 1.60 and 1.66 | 1.58 and 1.58 | 1.65 and 1.44 |
| L3 | 1.06 and 1.08 | 1.02 and 1.00 | 1.09 and 1.43 |
| L4 | 1.16 and 1.13 | 1.15 and 1.14 | 1.22 and 1.18 |
| L5, largest part and worst all-but-one | 1.09 and 3.84 MB | 1.09 and 3.82 MB | 1.07 and 3.79 MB |

- **P2s is P2 byte for byte at 162.0** on all three systems. The one unlocated shadow-tree subject, `:is(moz-checkbox, moz-toggle, login-doorhanger-username-field, moz-input-password):is(:state(disabled))`, is written only in a block for the document, so there is nothing to gate. Spike 2's P1 had 7 gated blocks and an L3 of 2.00 to 2.11 on Linux.
- **macOS is noisy:** its per-round L2 ranged from 1.05 to 2.05 within one attempt, and the whole restore's restyle took 24.9 ms in one attempt and 42.9 ms in the other.
- **No owner question arose from this run.** Neither the routing of unlocated subjects nor the inherited text values on the root were needed: the rules for ticked and unticked areas passed in the idle window on all three systems, with no cell on `font`, `color`, or the address bar's font size.
- **No widening for customization** (the agent's, by the rule fixed in the plan: take it only if its L2 on Linux is at most 1.8 and within 0.05 of P2s). Keeping every subject found in a customization target in every area that has one grows the tabs' part from 1,478 to 1,662 subjects, the window's from 1,631 to 1,956, and the menus' from 2,109 to 2,643, and the two largest all-but-one to 4.39 and 4.38 MB. Timed in the same seven rounds on a Linux desktop (2026-12-10), L2 was 1.92 and 1.96 widened against 1.75 and 1.80 without, so it is not taken. A widget moved into another area may therefore keep Nova's shapes there under a partial selection, which the site says.
- **As built, on all three systems** (Reference runs 48671368487, 48676052381, and 48681771746, 2026-12-11), the worst all-but-one measured L2 1.74 to 1.87 on Linux, 1.70 to 1.84 on Windows, and 1.49 to 1.81 on macOS; L3 at most 1.05 and L4 at most 1.23 anywhere. In the four runs after the choices of one part were removed (48752977242, 48758132802, 48762201867, and 48768978373) it measured L2 1.70 to 1.82 on Linux, 1.64 to 1.80 on Windows, and 1.28 to 1.67 on macOS, L3 at most 1.10, and L4 at most 1.30, on macOS. Single rounds reached L2 2.11 and L3 2.51 on Linux and L2 3.26 on macOS, in a run whose macOS median was 1.64. Every system's L2 went above the 1.8 that chose P2s in at least one run, where the run that chose it measured 1.58 to 1.66. Why it rose is not known: the roots fix (5ab09c5) and the parts as finally built both came after that run, and neither was timed on its own. Applied to these numbers, the rule above left the choice to the owner. **The owner raised L2's limit to 2.5 times (2026-12-11)**, keeping P2s and the five areas: the absolute cost is small (a density change restyled in about 40 ms against 22 ms on Linux and 70 ms against 42 ms on Windows), and 2.0 left runner noise a single round's reach from a red run. L3 and L4 keep their limits. If a run brings any system within 0.1 of a limit, the owner chooses again as above. The routing of unlocated subjects (P3) measured 1.03 to 1.22 in the run that chose P2s.
- **What the pipeline builds** on Linux 162.0: 2,791 of 3,721 subjects placed, 930 found nowhere, 209 of them dead; the areas keep 1,120 (sidebar) to 2,109 (menus) subjects, and no part has a gated block.

### The checks

Every capture strips the `--yesterfox-` properties before comparing. An element's area is read from its `--yesterfox-area` in the combination's own capture. Layout values that follow a neighbour's size are the capture's box and the resolved `width`, `height`, `top`, `right`, `bottom`, `left`, `perspective-origin`, `transform-origin`, `grid-template-rows`, and `grid-template-columns`.

| Rule | What it requires |
|---|---|
| R0, static | Area files hold only their own blocks, only layers the head declares, and only their own marker as a custom property. The base equals the whole restore's token part plus its marker. Checked in the pipeline and again by the site. |
| R1, the base | In every capture of a combination, every custom property of every element equals the whole restore's. |
| R2, ticked areas | Every cell equals the whole restore's. A layout cell may differ only while R5 and R7 hold, and on at most 16 elements per capture, each listed in the report with its cells. |
| R3, unticked areas | Every cell other than the layout values above equals the base alone's in the same state, except an inherited value equal to its parent's where the parent passed. |
| R4, elements | The elements of ticked areas are the whole restore's, those of unticked areas the base alone's, and the window is the whole restore's size. Every element whose cells differ carries an area. |
| R5, all joined | The base and every area joined equal the whole restore in every cell. |
| R6, not vacuous | The whole restore changes tokens, and each area owns at least one cell outside the layout values where the whole restore differs from the base alone. |
| R7, rule containment | In the all-joined browser, every rule of an area that matches an element matches only elements of that area, read through `InspectorUtils.getMatchingCSSRules` and the line ranges of the join. An element whose rules cannot be read fails it. |

- **Markers:** the head, the base, and every area carry a marker, and every capture reads all of them and the whole restore's. The ones a combination holds must be exact, the others empty.
- **What is checked, per system:** the base alone and all 31 mixes of areas in the idle default state; the base alone in the other scenes' defaults and in idle compact, dark, and Alpenglow; in each scene that opens an area, that area alone and the window alone; all joined in every scene, with R7 and the load check; and the base alone on 161.0, which must change nothing there. 48 browsers in all, plus one per scene to locate the subjects.
- **Why R7:** R2's excuse for layout values would otherwise pass a leak that sets only layout. R7 proved feasible on Linux 162.0: in all four scenes every element's rules were read and mapped to their part, including rules inside `@-moz-document` and `@layer`, nested rules, shadow trees, and pseudo-elements. The fallback planned for a failure, excusing only `grid-template-rows`, `grid-template-columns`, and the box, is not needed.
- **Why the cap counts elements (the agent's reading, 2026-12-10):** the plan capped R2's excuse at 16 cells, but opening the sidebar legitimately moves its neighbours: 54 layout cells on 10 elements with the window alone and 29 cells on 12 elements with the sidebar alone, in spike 2's captures. The cap bounds how much of an area may follow a neighbour, which elements measure. R6 leaves layout out, so that an area cannot pass as not vacuous by the cells R2 may excuse.

### Limits

Measured in CI on every system. Timing runs one browser at a time after the checks: the whole restore and the two largest all-but-one, five rounds in rotated order, each round's ratio against that round's whole restore, and the median as the verdict. L4 is a ratio here, not the spike's 2 s more, because the three systems' runners start the browser at different speeds; the spike's 964 ms more is 1.31 times.

| Limit | Must hold |
|---|---|
| L2 restyle, toggling density | worst all-but-one at most 2.5 times the whole restore (the owner's, 2026-12-11; 2.0 as planned) |
| L3 a custom property changed on the root | worst all-but-one at most 2.0 times the whole restore |
| L4 start to the first snapshot | worst all-but-one at most 1.5 times the whole restore |
| L5 size | each part at most 3.5 MB, worst all-but-one at most 12 MB, 1 MB being 10^6 bytes |

The parts are not merged while any system's L2 or L3 is within 0.1 of its limit; the owner then chooses, as under Pruning.

### What it cannot see

- Layout in unticked areas, which R7 bounds.
- Mixes of areas outside the idle default state, apart from the areas a scene opens.
- States and elements no scene shows, among them closed popups, customize mode, and buttons moved into another area. Pruning rests on the four scenes, so such elements in a ticked area may keep Nova's shapes.
- The base alone against either design: in the spike, 3 cells and 55 layout cells took values neither design has.

### CI time

The part checks were estimated to add 9 to 15 minutes per system: about 18 minutes for Linux, 19 for Windows, and 34 of the 45 allowed for macOS, against 8.9, 9.3, and 19.0 minutes in Reference run 48632973159. Measured in Reference runs 48671368487, 48676052381, 48681771746, 48752977242, 48758132802, 48762201867, and 48768978373, the jobs took 17.0, 14.7, 13.0, 16.3, 14.8, 19.9, and 14.5 minutes on Linux, 15.0, 14.3, 23.4, 18.5, 22.9, 23.5, and 24.4 on Windows, and 28.1, 32.2, 33.2, 30.3, 22.1, 31.3, and 18.8 on macOS, with 153 browsers each ([automation](../topics/automation.md)). If macOS takes more than 35 minutes in two consecutive runs, the agent raises the job's limit to 60 minutes. Beyond that the owner decides between checking only the base, each area alone, every all-but-one, and all together (12 of the 32 sheets), and a second job per system, which `main`'s protection would have to require.

## Each stylesheet alone, built first as the look and the icons

The first two parts, "Proton look" (`userChrome.css`) and "Proton icons" (`userContent.css`), were built and passed on Linux, Windows, and macOS in Reference run 48632973159 (PR #10). The area parts replaced them before a release offered them, and their folders `chrome-look/` and `chrome-icons/` and the list of choices were removed (2026-12-11). Each stylesheet alone remains what the site serves for every area without "Proton icons" and for "Proton icons" alone, and its check stays, recorded as the combinations `colours+tabs+window+urlbar+sidebar+menus` and `icons` ([restore check](../topics/restore-check.md#each-stylesheet-alone)).

### The two stylesheets alone

| Ticked | `userChrome.css` | `userContent.css` |
|---|---|---|
| Everything, the default | the whole restore's | the whole restore's |
| Every area, without "Proton icons" | the whole restore's | without rules |
| "Proton icons" alone | without rules | the whole restore's |

- **Each is one of the whole restore's stylesheets byte for byte,** with the other left empty, so it needs no new rules.
- **A sheet without rules** keeps the licence header and one comment naming the part not chosen, "Proton base" or "Proton icons". `userChrome.css` also keeps the `@layer` statement and both marker layers, so the canary of the layer order stays in every download. Every zip holds both sheets, so that unpacking it replaces an older one.
- **Nothing ticked is refused** by the site, since such a zip would change nothing.

### Markers

- **The marker names `userChrome.css` alone.** It used to hash both sheets. A download with one stylesheet without rules would then carry a marker that names a file it does not ship.
- **No marker in `userContent.css`.** Firefox applies that sheet to web pages too, so a property there would let any site detect Yesterfox. Reading one from chrome also proved unreliable on 161.0 and 162.0 (Linux, 2026-12-10). SVG documents loaded into a non-remote `<browser type="content">` got `userContent.css` on some loads and `userChrome.css` on others in the same session. Which URL worked changed with the order of the loads, for no reason found. HTML and `data:` pages never fired their load event.
- **So `userContent.css` proves itself otherwise:**
  - by its SHA-256 in the check's summary, which the site compares;
  - by what it does: `userContent.css` alone must pass rule (ii), and `userChrome.css` alone must draw every icon as 162.0 does.
- **`userChrome.css` alone and the whole restore share a marker,** and so do `userContent.css` alone and any `userChrome.css` without rules. A capture cannot tell those apart by the marker. What tells them apart is the icon drawings, judged in browsers of their own.

### The check

The whole restore keeps its full check, unchanged. Each stylesheet alone is judged within the target only, in `src/verify/choices.ts`:

- **`userChrome.css` alone, in the window:** in the default state of every scene, the window equals the target with the whole restore exactly: the same elements, properties, values, boxes, and window size (`sameWindow`).
- **`userChrome.css` alone, in the icons:** at every URL the icon check draws in the target, the drawing equals the target's without a restore exactly (`leftAlone`). A URL that the target draws blank or not at all fails, since nothing would be measured there.
- **`userContent.css` alone, in the window:** in the default state of every scene, the window equals the target without a restore exactly.
- **`userContent.css` alone, in the icons:** rules (i) to (v) and (vi) of the icon check, with its drawings in place of the whole restore's. Accepted entries apply as for the whole restore.
- **No vacuous pass:** `sameWindow` also requires that the whole restore changes the window in that scene. Without it, two captures that both show nothing would pass.

**Why default states and the target only:**

- `userChrome.css` alone is the whole restore's byte for byte. The `userChrome.css` beside `userContent.css` alone holds only marker rules.
- `userContent.css` reaches the main window only through the drawings of images and their intrinsic sizes. The icon rules never touch the root `svg` element's size. The drawings are judged by the icon batches, and the sizes by the window captures.
- The other states differ only in what `userChrome.css` does, which is the whole restore's or nothing, and in nothing the icons see: the document that an icon is knows nothing of the window's density, and asks for the colour scheme only for what is not drawn ([restore check](../topics/restore-check.md#icons-and-image-urls)).
- For the same reasons the No-op on 161, the load check of `userChrome.css`, and the check that every image URL loads carry over from the whole restore. Each covers the same files.

**What it costs:** 10 more browsers, 86 in all.

- 2 browsers in one icon batch, after the target's icons.
- 8 window captures, in 2 batches of 4 after the scenes.
- On a Linux desktop (2026-12-10) the icon batch took 3.3 s and each window batch 11.6 to 12.7 s, so 27 to 29 s in all. The whole check took 4 min 15 s there, and 4 min 47 s while the machine was busy with other work, against 3 min 45 s to 4 min 0 s with 76 browsers before.
- The hosted runners' figures are in their `browsers.json` after the first Reference run.

### The site

- **Without script, every link gives the whole restore,** as before. The checkboxes are hidden until the picker shows them, all ticked.
- **The picker** is `picker.js`, generated from functions in `src/site/picker.ts`, as the scripts sent to Firefox are, so there is no build step and no dependency.
  - It fetches the chosen files from `parts/<sha256>.css` and the licence from `parts/<sha256>.txt`, and checks each file's SHA-256.
  - It stores them uncompressed in a zip, which the visitor's browser offers as a download.
  - It refuses to offer a zip whose SHA-256 differs from the one the site generator computed. The generator computes it with the same functions, so the page can show the hash before anything is assembled.
- **One zip layout:** `zipContainer` lays out the stored zips and the deflated whole zips alike. The whole zips came out byte for byte as before the change.
- **The page** carries its manifest as a JSON data block and sets a Content Security Policy that allows only the site's own style sheet, script, and files.
- **The release** attaches only the whole zips, as before.

## Rejected: exact parts per area

Before the owner chose two parts, the agent designed six checkboxes for the owner's areas: "Toolbars and window", "Tabs", "Address bar", "Sidebar", "Menus and panels", and "Icons". The owner had named them and ruled out a colours checkbox, so that each area brings its own colours and shapes.

The design had no shared part:

- every rule of a part was limited to its area's elements;
- the 38 blocks for shadow trees were gated by a style query on the area;
- each part stated the tokens at its own roots and gave the target's values back at the roots of other areas nested inside it.

A spike measured it on Linux with 162.0 (2026-12-10), against limits fixed before it ran:

| Limit | Must hold | Measured |
|---|---|---|
| L1 correctness | all parts equal the whole restore; each part alone equals it inside its area and the target outside | passes in the idle default and compact states, but only after three changes to the design (below) |
| L2 restyle, toggling density | worst all-but-one at most 2.0 times the whole restore | 13.0 times: 251.8 ms against 19.3 ms |
| L3 changing a custom property on the root | all parts at most 2.0 times the whole restore | 10.2 times: 18.38 ms against 1.80 ms |
| L4 start, to the first snapshot | worst all-but-one at most 2 s more than the whole restore | 5.5 s more: 8,250 ms against 2,731 ms |
| L5 size | each part at most 3.5 MB, worst all-but-one at most 12 MB | 3.87 to 4.58 MB per part, 17.5 to 18.2 MB all but one; the whole restore is 3.04 MB |
| L6 tokens set by scripts | a token set inline on an ancestor survives under every part | passes |

The three changes L1 needed:

- **Restating is not inheritance.** Restating an ancestor's declarations at an area root resolves `var()` at the root, where some roots declare referenced tokens themselves. So the ancestors' values had to be kept under renamed tokens.
- **Roots inside parts left to Nova are not roots.** Area roots inside the URL bar's results list must not count as roots.
- **The root's own declarations** had to be restated in both directions.

What the costs come from:

- In L2 the scope rules account for about 150 ms. The rest is size: with scoping, gating, and the area limits all removed, all-but-one was still 4.2 times as slow and 2.9 s slower to start.
- How much of the scope rules' cost is the rule that yields to inline styles, which matches against ancestors, was not separated.
- Dropping subjects by where they were located, the planned next step, touches neither the scope rules nor the gating. So it could not bring L2 or L3 within their limits.

## Open

- **"Proton icons" covers only drawings inside files.** Where Nova names another file than Proton through a `url()` in a chrome rule, `userChrome.css` brings Proton's file back, and the icons alone keep 162.0's choice there. The site says so beside the checkboxes.
- **The "not restorable" list describes the whole restore.** For example, "icons that Nova redrew are Proton's again" is untrue without the icons. The site says so beside the checkboxes instead of changing the list.
- **A stored zip is larger** than a deflated one: about 3.1 MB for every area without the icons on Linux, against about 0.28 MB for the deflated zip of the whole restore. The browser assembles it locally; what it fetches is the stylesheets and the licence.
