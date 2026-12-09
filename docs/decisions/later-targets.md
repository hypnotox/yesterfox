---
type: Architecture Decision
title: Targets after Firefox 161
description: How a restore for Firefox 162 and later is generated from 161 and judged with four captures, an accepted-differences file, and scheduled runs against Beta and Nightly; read before building a target other than 161, the gate file, or the maintenance loop.
decision_status: accepted
status: draft
---

# Decision: targets after Firefox 161

Agreed with the owner on 2026-11-28, after an independent check tested the verification design. Partly in effect: the restore check judges the restore on the first target, 162.0, from the four captures below, but the restore does not pass there yet, nothing is published, and nothing runs against Beta or Nightly.

## Context

Measured by an independent check on the 161.0 release, 162.0b3, and 163.0a1 (Linux, headless idle window; not re-run):

- **The pref** is locked on in 162.0b3 and 163.0a1, and a user value is ignored.
- **Engine changes swamp a direct comparison against 161.** Between 161 and 162.0b3, both with Nova, 1,538 of 2,213 matched elements differ, all because one computed keyword was renamed (`position-visibility: anchors-visible` became `anchor-visible`). 163.0a1 also adds 13 computed properties. Real UI drift is small: 4 elements in 162.0b3 and 13 in 163.0a1 beyond that keyword, plus 29 to 40 added and 37 to 38 removed elements.
- **A capture of 161 with Nova separates the cases.** With a 161-derived token restore applied to 162.0b3, 96 elements were Nova differences the restore had not undone (106 on 161 itself), 1,538 were drift, and 0 were side effects of the restore. 163.0a1 gave the same three numbers.
- **Mozilla is already removing the pref's code paths.** In 163.0a1, 149 of 161's 2,020 Nova-on declarations are no longer inside a Nova-on block (108 are unconditional) and 56 of the 253 Proton-only declarations are deleted. 162.0b3 shows 45 and 6. Token names are stable so far: 2 of 696 are gone (a count from a listing that may be off; see [measurement](../topics/measurement.md)).

Mozilla's product-details data listed 162 for 2026-12-04, with Beta at 162.0b3 and Nightly at 163.0a1 (read 2026-11-28).

## Decision and rationale

- **Generate from 161's Nova and Proton structure, never the target's,** and take the list of loaded stylesheets from a running 161. Later versions no longer hold both designs. From the target come only where 161's icon files are and the URLs they are asked for by (below).
- **Four captures once the target is not 161:** Proton, 161 with Nova, the target, and the target with the restore. The gate fails where Nova changed something in 161 and it still differs, and where the restore changed something Nova had not. Differences between 161 with Nova and the target are drift, reported separately as the list on which the reference is silent. Except, by the owner's answer of 2026-12-09, drift on a property that a Nova rule of the target sets on that element: it fails unless the restore undoes it or an accepted difference takes it ([restore check](../topics/restore-check.md)).
- **Compare standard properties that both builds have.**
- **Run No-op for every target's restore,** on the reference build.
- **One accepted-differences file** lets the gate pass and is published as the "not restorable" list ([distribution](distribution.md)). Each entry has an operating system and a version range, and the gate also fails when a listed entry no longer differs. The file is `src/verify/accepted.ts`, a TypeScript module checked with the code; its entries also name the properties they accept, and name exact pinned versions instead of a range, since every target so far is pinned ([restore check](../topics/restore-check.md)). Both are the agent's choice (2026-12-09), to revisit once moving targets come.
- **Discovery never fails a build:** the Scope and Remaining reports are CI artifacts. Verification is Noise, Gate, and No-op, on pull requests, on a schedule against Beta and Nightly, and before publishing.
- **Maintenance loop.** Scheduled CI runs the harness against Beta and Nightly. A regression opens an issue with the measurement differences; an agent fixes the generator and merges. The owner agreed that an agent will be woken and will decide how ([roadmap](../roadmap.md)).

## Consequences

- Icons of two builds are compared as drawn by the same browser: the reference's Proton drawings are read from its archives and drawn in the target, which avoids that files with the same text come out differently in 161 and 162 (one, reported).
- Icon files move: 161's restore names five that no longer load in 162.0, `audio.svg`, `audio-muted.svg`, `picture-in-picture-open.svg`, `play-fill.svg`, and `pause-fill.svg` (Linux, tested 2026-12-09; three were reported for 162.0b3 and 163.0a1). So the generator takes from the target where each of 161's files is and by what URLs it is asked for, and nothing else; the check fails on a URL of the target that the restore does not name or that does not load ([restore generation](../topics/restore-generation.md), [restore check](../topics/restore-check.md)).
- The restore's undoing of Nova's rules is derived from 161's stylesheets. Where a later version has moved a Nova rule out of its pref block or changed it, the 161-derived rules may no longer cover it; the gate is what shows that.
- GitHub disables scheduled workflows in a public repository after 60 days without repository activity, so the scheduled runs need a keepalive (reported).
- Release, Beta, and Nightly builds have no fixed hash to pin, which is open in the [roadmap](../roadmap.md). Element keys may pair different elements across versions; a comparison of two builds does not pair the keys whose elements may differ ([measurement](../topics/measurement.md)).
