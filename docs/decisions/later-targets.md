---
type: Architecture Decision
title: Targets after Firefox 161
description: How a restore for Firefox 162 and later is derived from the target's own stylesheets with 161's Proton stated over them, and judged directly against Proton 161 with a No-op on 161, a renames table, entries for elements gone or added, and scheduled runs against Beta and Nightly; read before building a target, the gate, the accepted differences, or the maintenance loop.
decision_status: accepted
status: draft
---

# Decision: targets after Firefox 161

Decided by the owner on 2026-12-09, replacing the design agreed on 2026-11-28 ([history](#history)). In effect for 162.0, the first target: the generator derives its restore from 162.0's own stylesheets with 161's Proton stated over them, and the restore check judges 162.0 with it directly against Proton 161, with the No-op on 161 ([restore check](../topics/restore-check.md)). Its accepted differences and the exception below hold the values the hosted runners measured, for Linux and macOS in Reference run 48428914497 and for Windows in Reference runs 48562425375 and 48565477150; which runs pass with them is in the [roadmap](../roadmap.md). The restore for 162.0 is published since v0.1.0 ([distribution](distribution.md)); nothing runs against Beta or Nightly.

## Context

- **The pref is locked on from 162.** Started with `browser.nova.enabled` set to false, 162.0 still reports it true (tested on Linux, 2026-12-09); an independent check found the same in 162.0b3 and 163.0a1 (reported; [Firefox builds](../topics/firefox-builds.md)).
- **Mozilla is removing the pref's code paths.** In 163.0a1, 149 of 161's 2,020 Nova-on declarations are no longer inside a Nova-on block (108 are unconditional) and 56 of the 253 Proton-only declarations are deleted; 162.0b3 shows 45 and 6 (reported). 162.0's stylesheets hold 14 Nova declarations that 161's do not and 44 that left the pref block or changed beside it, the same on Linux, Windows, and macOS (run 48394731255). A restore derived from 161 alone was not made for these.
- **Engine changes between builds touch most elements.** Between 161 and 162.0b3, both with Nova, 1,538 of 2,213 matched elements differ, all because one computed keyword was renamed (`position-visibility: anchors-visible` became `anchor-visible`). 163.0a1 also adds 13 computed properties. Beyond that keyword the UI drift was small: 4 elements in 162.0b3 and 13 in 163.0a1, plus 29 to 40 added and 37 to 38 removed elements (reported).
- **What people get is the target.** A comparison of 161 with Nova against 161 with Proton shows what 161's pref changes, not what someone on 162 sees. In the owner's words: "We should really stop comparing 161 vs 161 with flags differing. It's now 161 with the flag active to have the old design vs 162 which only has the new design."

## Decision

The owner's, on 2026-12-09:

- **Proton is 161.0 with `browser.nova.enabled` off, and Nova is the target as it runs.** 161 serves only as Proton and for the No-op below. Nothing captures 161 with Nova.
- **One restore per target, derived from both builds.** Its undoing of Nova's rules comes from the target's own stylesheets, and 161's Proton declarations are stated again over it. Where the undoing also takes away the target's own declarations that hold in both designs, those are stated again beneath 161's (the fill).
- **The restore is judged directly:** the target with its restore against Proton 161, in every scene and state. The No-op checks that 161 with the restore is Proton 161 unchanged.
- **Tokens are compared across the builds.** The tokens the restore states must have Proton 161's values in the target. Tokens that only one of the builds has are reported and not judged. This replaces comparing token values only within the reference build ([verification by measurement](measured-verification.md)).
- **Engine renames are a table.** A value or property that Firefox renamed between the builds, such as `anchors-visible`, is compared through a table of renames.
- **Elements gone from the target or new in it** pass only through accepted differences written by hand, each with its reason.
- **One unpublished exception.** `#sidebar-box` may have `padding-left` 0 px in Proton and 8 px with the restore, only while it is `display: none` in both captures, which the check asserts, in the No-op and the direct check alike. 161 sets that padding by script only while the box is shown, and the fill gives the hidden box the target's 8 px. The generator first tries to avoid it. The owner extended it on 2026-12-10: the exception takes each system's own measured value, pinned for each system, 8 px on Linux and 5.5 px on macOS (Reference run 48428914497), and on Windows the value its own run measures, 6 px (Reference runs 48562425375 and 48565477150); it stays unpublished and holds only while the box is `display: none` in both captures.
- **Base drift is put back** (owner, 2026-12-10). Where the target changed something the restore touches, the restore states Proton 161's value wherever it can, such as the mini-window icon, the tokens of `#more-actions-manage-settings`, and the `--tab-group-*-text-invert` tokens. The agent had read the owner's direction that way on 2026-12-09; asked, the owner confirmed it: "Yes, we want 161's values".

Beta, Developer Edition, and Nightly, the owner's on 2026-12-12:

- **Each is pinned like a release.** One build of each channel is pinned by URL and SHA-256, so that a run can be repeated and nothing Mozilla publishes turns a pull request red. A pin is moved forward by a pull request: by hand for now, later from the scheduled runs below. This answers the moving-target question, which had considered a resolver that picks the newest build at run time.
- **Every pinned target gates merging,** as 162.0 does: the restore check of each target must pass on every system before a pull request merges.
- **Beta stands for Developer Edition.** The target for 163 is the beta, not Developer Edition: 163.0b3 of both have the same stylesheets and icons byte for byte, and differ in branding, a few prefs, and what a new profile shows, the built-in Dark theme and a developer tools button in the toolbar (tested on Linux, 2026-12-12). The restore check runs with the Dark theme besides Alpenglow, which covers how Developer Edition looks by default.

The agent's reading of the owner's direction, on 2026-12-09 and not confirmed by the owner:

- **Only tokens Proton lacks are report-only.** The check reads "tokens that only one of the builds has" as tokens Proton 161 lacks on the element, such as one new in the target, and reports those. A token that only Proton has, which the restore states again, is judged like any other and must have Proton's value in the target with the restore. This is stricter than the owner's words ([verification by measurement](measured-verification.md), [restore check](../topics/restore-check.md)).

Kept from 2026-11-28:

- **Compare standard properties that both builds have.**
- **One accepted-differences file** lets the gate pass and is published as the "not restorable" list ([distribution](distribution.md)). Each entry names an operating system and a version, and the gate also fails when a listed entry no longer differs. The file is `src/verify/accepted.ts`, a TypeScript module checked with the code; its entries name the properties they accept and exact pinned versions instead of a range, since every target so far is pinned ([restore check](../topics/restore-check.md)). Both are the agent's choice (2026-12-09), to revisit once moving targets come.
- **Reports never fail a build.** What the target's stylesheets hold and what the restore leaves are CI artifacts. Verification is Noise, the gate, and the No-op, on pull requests, on a schedule against Beta and Nightly, and before publishing.
- **Maintenance loop.** Scheduled CI runs the harness against Beta and Nightly. A regression opens an issue with the measurement differences; an agent fixes the generator and merges. The owner agreed that an agent will be woken and will decide how ([roadmap](../roadmap.md)).

## Consequences

- Each target needs its own probe of its stylesheets and its own restore, on every system ([derived restore](derived-restore.md)).
- Drift that the restore puts back stays at 161: a later fix by Mozilla on an element the restore touches is overridden too. The generator lists the drift it states again (`alignment.protonLost.baseDrift` in `derivation.json`), and whoever settles a target reads that list for it. For 162.0 on Linux it holds 208 declarations (read 2026-12-09): 40 tab tokens and 27 of the tour's highlight, the mini-window button's icon, the tokens of `#more-actions-manage-settings`, and 161's rules for elements that 162.0 rebuilt and that no longer match there, such as the split-view footer and the tab-group editor's swatches; besides those, 161's values come back on panels and views that 162.0 changed and no scene shows, such as customize mode, the report-broken-site and translations panels, the unified extensions panel, and the trust panel's toggle; and 161's rules come back for states of the main window that no scene captures: the padding and title-bar spacers of maximised, tiled, and fullscreen windows, the padding of `#nav-bar` in the AI window, the title bar's corner radius on Linux, the first tab's padding with vertical tabs, a tab label hidden until it fades in, and the sidebar's border when it expands on hover. None of these shows a problem in the checked scenes.
- The fill and 161's declarations are important user declarations, so they also beat a script's inline style on the same element.
- The restore in parts is established anew for each target, on every system ([selectable parts](selectable-parts.md)): the locate pass places the property part's subjects in the target's own window, and the check fails if a root of an area matches no element in any scene, as when the target renames it, or if the target shows an element named like the results list outside it ([restore generation](../topics/restore-generation.md)). A root that a later target renames is changed in `src/generate/areas.ts`, together with the decision's list of roots.
- The accepted list grows with each target, mostly by elements gone or added in closed panels.
- With no capture of 161 with Nova, a fault of the generator shows only mixed with drift between the builds.
- Icon files move between builds: 161's restore names five that no longer load in 162.0, `audio.svg`, `audio-muted.svg`, `picture-in-picture-open.svg`, `play-fill.svg`, and `pause-fill.svg` (Linux, tested 2026-12-09). The generator takes from the target where each of 161's files is and by what URLs it is asked for, and the check fails on a URL the restore states that does not load ([restore generation](../topics/restore-generation.md), [restore check](../topics/restore-check.md)).
- GitHub disables scheduled workflows in a public repository after 60 days without repository activity, so the scheduled runs need a keepalive (reported).
- A pinned beta or Nightly ages: the site says which build it was checked on, and users of a newer one may see what that build changed until a pull request moves the pin. Each target is judged in a job of its own on every system ([automation](../topics/automation.md)), so each one adds CI time. Element keys may pair different elements across versions; a comparison of two builds does not pair the keys whose elements may differ ([measurement](../topics/measurement.md)).

## History

- **2026-11-28, agreed with the owner** after an independent check tested the verification design: generate from 161's Nova and Proton structure, never the target's; judge from four captures, Proton, 161 with Nova, the target, and the target with the restore; report differences between 161 with Nova and the target as drift. The restore check came to judge 162.0 that way on 2026-12-09.
- **2026-12-09, amended twice by the owner:** the generator might read the target's own Nova rules, and drift on a property that a Nova rule of the target sets on the element was to fail unless the restore undid it or an accepted difference took it.
- **2026-12-09, replaced by this decision**, together with both amendments. The record as it stood before: `git show f22718e:docs/decisions/later-targets.md`.
