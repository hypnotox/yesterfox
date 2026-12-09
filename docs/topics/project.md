---
type: Project Topic
title: Project
description: What Yesterfox builds, how its pipeline fits together, where the code for each step lives, and what the restore cannot bring back; applies to every change.
paths:
  - '**'
---

# Project

Yesterfox gives people the previous Firefox look on current Firefox without writing CSS themselves. The target is the pre-redesign "Proton" look on top of the "Nova" redesign. "Proton" means the Firefox 161.0 release with `browser.nova.enabled = false` ([scope and reference](../decisions/scope-and-reference.md)).

Nothing is published yet. What is done, what is next, and what is undecided are in the [roadmap](../roadmap.md).

## The pipeline

| Step | What it does | Code | Topic |
|---|---|---|---|
| Builds | Downloads the hash-pinned Firefox 161.0 for this system and starts it headless in a known state | `src/firefox/`, `src/marionette/` | [Firefox builds](firefox-builds.md) |
| Capture and compare | Records the box and computed standard properties of every element of the main window, in the idle window and in other scenes, and lists the differences between two captures; draws every SVG file of the build | `src/capture/`, `src/compare/` | [Measurement](measurement.md) |
| Instrument check | Proves on the reference build that the instrument measures something, repeatably and completely (`npm run verify:reference`) | `src/verify/instrument.ts`, `reference/` | [Measurement](measurement.md) |
| Generate | Reads the stylesheets the running browser loads and derives `userChrome.css` from them, and `userContent.css` from the icons that differ | `src/generate/`, `src/restore/` | [Restore generation](restore-generation.md), [user stylesheets](user-stylesheets.md) |
| Restore check | Installs the generated restore in the reference build and judges what it does there (`npm run verify:restore`) | `src/verify/restore.ts`, `src/verify/target.ts`, `src/verify/accepted.ts`, `src/verify/loaded.ts`, `src/verify/icons.ts`, `src/verify/discovery.ts` | [Restore check](restore-check.md) |

Each system's hosted runner generates and verifies its own restore; a developer machine does so for Linux only. A change to the generator or to a check is therefore verified only once the Reference workflow has passed for the pushed commit on all three systems ([automation](automation.md)): Nova changes other things on Windows and macOS than on Linux, and Firefox has rejected a generated rule on Windows alone.

Why the project is built this way is in `docs/decisions/`: [how the restore is derived](../decisions/derived-restore.md), [verification by measurement](../decisions/measured-verification.md), [targets after 161](../decisions/later-targets.md), [output and distribution](../decisions/distribution.md), [stack](../decisions/stack.md), [licences](../decisions/licence.md), [name](../decisions/name.md), and the [operating model](../decisions/operating-model.md).

## What the restore cannot bring back

Keep this list true; together with the accepted differences in `src/verify/accepted.ts`, which name each element and property the checks accept as not put back, with its systems and versions ([restore check](restore-check.md)), it becomes the published "not restorable" list.

- **Behaviour.** CSS cannot reach what Firefox's scripts do differently with Nova.
- **The list of results under the URL bar** keeps Nova's look entirely, apart from icons whose file differs between the designs, which are Proton's everywhere. The badges on its rows stay Nova's. Nova's script builds its rows from other elements, which Proton's rules break (`src/generate/structure.ts`). Under the Proton-shaped field it is placed as neither design places it: Nova's rounded panel, about 9 px wider than the field on each side (161.0 on Linux).
- **The tab-group editor** gets Proton's styling on Nova's order of elements: the colour swatches above the name field.
- **The inside of some components.** Where Nova styles an element inside a component's own tree with a rule of that component, a user stylesheet cannot undo it for that component alone. This leaves Nova's values on the find bar's fields and buttons, a row of the sidebar's tab preview, and the placing of the icon in a notification bar ([restore generation](restore-generation.md)).
- **Everything outside the main window's own stylesheets.** The generator reads 33 of the 99 CSS files that mention the Nova pref (reported, 161.0 on Linux). The rest belong to content pages such as the new tab page and settings, the sidebar's own document, the AI window, and similar, and are not restored, apart from icons whose file differs between the designs. Where Nova's CSS names another file there, as on the private browsing page, it stays. Vertical tabs are outside what is read as well.
- **The faint tint of the tag icon** (`places/tag.svg`) is left out, for lack of elements in Nova's file to draw it on.
- **Installed themes** lose some of their colours under the restore.

## Labels on what is known

Facts about Firefox in these docs were measured on the build named beside them. "Tested" or "observed" means an agent of this project saw it directly, and a fact without a label was observed too. "Reported" means an independent check or review measured it and it was not re-run. "Third-party" means news or forum reporting that was not confirmed against Mozilla sources. Treat a number for one build or system as true of that build or system only. The brief these docs replaced holds every measurement as first recorded: `git show 666f706:handoff.md`.
