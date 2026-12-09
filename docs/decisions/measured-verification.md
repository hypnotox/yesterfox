---
type: Architecture Decision
title: Verification by measurement
description: A harness measures headless Firefox and compares computed properties and boxes against the hash-pinned Proton reference captured in the same job, never pixels, except for icons within one build, and never committed fixtures; read before changing what is captured, compared, or enforced.
decision_status: active
status: stable
---

# Decision: verification by measurement

Agreed with the owner in outline on 2026-11-28, revised the same day after an independent check, and in effect for Firefox 161: `npm run verify:reference` and `npm run verify:restore` pass on Linux, Windows, and macOS. What applies to targets after 161 is in [later targets](later-targets.md). The comparisons below were changed for targets on 2026-12-09, by the owner's direction recorded there; the restore check judges them in `assessDirect`, which `npm run verify:restore` does not run yet ([restore check](../topics/restore-check.md#the-direct-check)).

## Decision and rationale

- **Verification is the core of the project.** A harness drives headless Firefox, measures the UI, and asserts that Nova plus the generated restore matches the pinned Proton reference.
- **Compare measurements, not pixels.** "Tab height expected 36, got 32" is actionable; a pixel difference between two Firefox versions never is. The exception is icons, whose drawings are compared as pixels within one build, file by file, with a tolerance for those drawn anew (agent's choice, 2026-11-30): computed style cannot tell which drawing an icon shows, and a difference still names the file.
- **Three building blocks.** *Generate* writes the restore. *Capture* starts one Firefox in one state and records its measurements. *Compare* is a pure function from two captures to a list of differences.
- **Pseudo-elements are measured too** (agent's choice, 2026-12-09): a capture records each `::before` and `::after` that has content as an element of its own, by its computed style alone, since Firefox gives no box for one. A restore that fixes an element must also fix what Nova changed in its pseudo-elements.
- **The reference is captured live** from the hash-pinned 161.0 build in the same job as what is compared with it, not read from committed fixtures.
- **Standard properties, and the restore's tokens,** are what is compared between builds. A capture records the tokens the restore states, and with the restore each must have Proton 161's value in the target on every element both builds hold where Proton has it, since a token locates a wrong restore whose effect the captured states do not show (the owner's answer of 2026-12-09; before, token values were compared only within the reference build). A token that Proton lacks there, such as one new in the target, is reported and not judged: what it does shows in standard properties (agent's choice, 2026-12-09).
- **The comparisons.** Proton is 161.0 with Nova off, and Nova is the target as it runs ([later targets](later-targets.md)). *Noise*: Proton against Proton, and the target against the target, must be empty. *Scope*: the target against Proton, what there is to restore. *Remaining*: the target with its restore against Proton. *Gate*: Remaining minus what is accepted, must be empty; it judges elements' own differences, so an accepted difference also takes what follows from it (agent's choice, 2026-12-09). *No-op*: Proton with the target's restore against Proton, must be empty, apart from one difference on a hidden element that the owner allowed on 2026-12-09 and that is not published. On 161 itself, which the restore check still judges until then, Nova is 161 with Nova on.
- **Three states from the start:** default, compact density, and dark scheme.
- **Guard against an instrument that measures nothing.** Every check has the form "this comparison is empty", which an instrument that measures nothing also satisfies. So each capture proves the restore loaded through a marker property, Scope must contain known differences, and committed lists of the reference's elements and properties keep the capture from shrinking unnoticed.

## Consequences

- A fix can be judged by a number, and a regression report can name the element and the property.
- Only what a capture shows is verified. So far that is the main window in a few scenes; most closed menus and panels, hover states, and other windows are not measured ([measurement](../topics/measurement.md), [restore check](../topics/restore-check.md)).
- Icons are drawn and compared apart from the captures, in every SVG file of the build ([measurement](../topics/measurement.md)). How to judge icons across builds is in [later targets](later-targets.md).

## Material alternatives

- **Pixel comparison of screenshots:** rejected as above. Screenshots stay useful to a person or agent looking at one state, and found a defect the numbers hid ([restore check](../topics/restore-check.md)).
- **Committed fixtures of the reference:** not chosen; the reference is captured live instead. A full capture including custom properties was 94 MB per state, and about 1.2 MB with tokens stored once and only differing standard properties per element (reported).
