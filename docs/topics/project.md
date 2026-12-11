---
type: Project Topic
title: Project
description: What Yesterfox builds, how its pipeline fits together, where the code for each step lives, and what the restore cannot bring back; applies to every change.
paths:
  - '**'
---

# Project

Yesterfox gives people the previous Firefox look on current Firefox without writing CSS themselves. The target is the pre-redesign "Proton" look on top of the "Nova" redesign. "Proton" means the Firefox 161.0 release with `browser.nova.enabled = false` ([scope and reference](../decisions/scope-and-reference.md)).

The first release, v0.1.0, publishes the restore for Firefox 162.0 at https://hypnotox.github.io/yesterfox/ ([publication](publication.md)). What is done, what is next, and what is undecided are in the [roadmap](../roadmap.md).

## The pipeline

| Step | What it does | Code | Topic |
|---|---|---|---|
| Builds | Downloads the hash-pinned Firefox 161.0 and the target, 162.0, for this system and starts them headless in a known state | `src/firefox/`, `src/marionette/` | [Firefox builds](firefox-builds.md) |
| Capture and compare | Records the box and computed standard properties of every element of the main window, in the idle window and in other scenes, and lists the differences between two captures; draws every SVG file of the build | `src/capture/`, `src/compare/` | [Measurement](measurement.md) |
| Instrument check | Proves on the reference build that the instrument measures something, repeatably and completely (`npm run verify:reference`) | `src/verify/instrument.ts`, `reference/` | [Measurement](measurement.md) |
| Generate | Reads the stylesheets that both builds load and derives the target's `userChrome.css` from them, and `userContent.css` from the icons that differ; locates the rules in the target and splits `userChrome.css` into a Proton base and five areas | `src/generate/`, `src/restore/` | [Restore generation](restore-generation.md), [user stylesheets](user-stylesheets.md) |
| Restore check | Installs the restore made for the target, Firefox 162.0, in it and judges it directly against Proton, checks that the reference build with it is Proton unchanged, judges the look alone and the icons alone in the target, and judges and times every combination of the base and the areas that the site can serve (`npm run verify:restore`) | `src/verify/direct.ts`, `src/verify/restore.ts`, `src/verify/accepted.ts`, `src/verify/renames.ts`, `src/verify/loaded.ts`, `src/verify/icons.ts`, `src/verify/aliases.ts`, `src/verify/choices.ts`, `src/verify/parts.ts`, `src/verify/containment.ts`, `src/verify/timing.ts`, `src/verify/part-batches.ts` | [Restore check](restore-check.md) |
| Publish | Builds the site from every system's checked restore, with a zip per system, the choice of the look and the icons, which the visitor's browser assembles from checked files, the install instructions, and the "not restorable" list (`npm run site`); a release tag deploys it | `src/site/`, `src/build-site.ts`, `.github/workflows/release.yml` | [Publication](publication.md) |

Each system's hosted runner generates and verifies its own restore; a developer machine does so for Linux only. A change to the generator or to a check is therefore verified only once the Reference workflow has passed for the pushed commit on all three systems ([automation](automation.md)): Nova changes other things on Windows and macOS than on Linux, and Firefox has rejected a generated rule on Windows alone.

Why the project is built this way is in `docs/decisions/`: [how the restore is derived](../decisions/derived-restore.md), [verification by measurement](../decisions/measured-verification.md), [targets after 161](../decisions/later-targets.md), [output and distribution](../decisions/distribution.md), [stack](../decisions/stack.md), [licences](../decisions/licence.md), [name](../decisions/name.md), and the [operating model](../decisions/operating-model.md).

## What the restore cannot bring back

The site publishes the items of this list as they are written, followed by what `src/verify/accepted.ts` accepts on each Firefox version it offers ([publication](publication.md), [restore check](restore-check.md)). Write each item for people who install the restore: what they see, in plain words, with no file names or code paths. The site keeps bold and code but drops links and this paragraph, and refuses a nested list. How each limit comes about is in [restore generation](restore-generation.md); keep this list true as the project learns more.

- **Behaviour.** Nova also changes what parts of Firefox do, and a stylesheet cannot change what Firefox's scripts do.
- **The list of results under the address bar** keeps Nova's look, apart from icons that Nova redrew, which are Proton's again. The badges on its rows stay Nova's too, since Nova builds the rows from other elements than Proton. Under the Proton-shaped address bar it opens as Nova's rounded panel, about 8 px wider than the bar on each side (measured on Firefox 162.0 on Linux).
- **The tab-group editor** keeps Nova's order of elements: the colour swatches above the name field.
- **The inside of some components.** Where Nova styles the inside of a component in a way a user stylesheet cannot single out, Nova's look stays: on the find bar's fields and buttons and a row of the sidebar's tab preview. What this leaves in the checked scenes of a Firefox version, such as where the icon of a notification bar sits, is listed with that version.
- **Parts of the window that no checked scene shows.** The restore reaches only the kinds of element that the main window shows in the scenes the project checks, so some elements of what appears only at other times keep the look of the Firefox version they run in where it differs from Proton's. On Firefox 162.0 these include the height of the find bar, the colour of the line that marks the tabs of a tab group, the rounder corners of the items in the downloads panel, and how faded the toolbar items that cannot be moved look while customizing the toolbar.
- **Pages and windows other than the main browser window,** such as the new tab page, settings, the sidebar's own pages, and the pages inside the AI window, keep Nova's look, apart from icons that Nova redrew. Where Nova shows another picture there, as on the private browsing page, that stays as well. The AI window's own toolbars are those of a browser window and get the restore, but no check looks at them. Vertical tabs keep Nova's look too.
- **The tag icon** is drawn without the faint tint Proton gives part of it.
- **Choosing only some areas.** An area you leave unticked keeps Nova's layout but takes the Proton base, Proton's colours with many of its rounded corners and spacings, so it looks like neither Nova nor Proton as they were: its tabs, for example, end up between the two in height, and some of its text, border, and icon colours stay Nova's. A ticked area next to an unticked one follows its neighbour's size: with the sidebar open and only the toolbars and window ticked, the page sits 4 to 10 px further left than with every area, depending on the system, and with only the sidebar ticked the sidebar sits 1 px higher (measured on Firefox 162.0 on Linux, Windows, and macOS). Inside a ticked area, a button you moved there from another area or into the overflow menu, and parts of Firefox built only when used, such as customize mode, may keep Nova's shapes. Menus and panels are checked less closely than the rest, since no checked view opens one, and vertical tabs, which count as tabs, are not checked at all. Tick every area to get the whole restore, to which only what this says of menus, panels, and vertical tabs applies.

## Labels on what is known

Facts about Firefox in these docs were measured on the build named beside them. "Tested" or "observed" means an agent of this project saw it directly, and a fact without a label was observed too. "Reported" means an independent check or review measured it and it was not re-run. "Third-party" means news or forum reporting that was not confirmed against Mozilla sources. Treat a number for one build or system as true of that build or system only. The brief these docs replaced holds every measurement as first recorded: `git show 666f706:handoff.md`.
