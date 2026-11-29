---
type: Architecture Decision
title: Scope and reference
description: What Yesterfox restores (Proton on Nova, as one full preset) and what "Proton" means (Firefox 161.0 with the Nova pref off); governs what the generator aims at and what every check compares against.
decision_status: active
status: stable
---

# Decision: scope and reference

Agreed with the owner on 2026-11-28 and in effect: the pinned reference builds, the generator, and both checks are built on it.

## Context

The "Nova" redesign shipped in Firefox 157. Until Firefox 161 the pref `browser.nova.enabled` switched back to the previous "Proton" design; from 162 the pref is locked on and Mozilla is removing the Proton code (see [later targets](later-targets.md)). Hand-maintained restore themes already exist:

| Project | Notes as of 2026-11-28 |
|---|---|
| [JibsouX/firefox-proton-anti-nova-theme](https://github.com/JibsouX/firefox-proton-anti-nova-theme) | CSS plus icons, macOS-first, the most stars of the three at the time |
| [lokulin/firefox-de-nova](https://github.com/lokulin/firefox-de-nova) | Written against 161, Windows, 190 SVGs |
| [cnieuweboer/Firefox-Nova-to-Proton](https://github.com/cnieuweboer/Firefox-Nova-to-Proton) | Single file, self-described as incomplete |

No generator and no verified, automatically maintained restore was found.

## Decision and rationale

- **Scope:** restore Proton on Nova. Restoring older designs is a possible later ambition, not a current goal.
- **One preset:** a single "full Proton" restore. Per-component toggles wait until issues ask for them, because the reference only defines full Proton and partial combinations cannot be verified against it.
- **The reference:** "Proton" is the Firefox 161.0 release with `browser.nova.enabled = false`. 161 is the last release that honours the pref, so it is the newest build in which the two designs can be compared with nothing else changed. The pref switches designs on the 161.0 release on Linux, Windows, and macOS (observed).
- **Platforms:** Linux, Windows, and macOS are all in scope from the first release.
- **What justifies the project:** a static theme already serves "give me Proton back". Yesterfox is worth building for verified fidelity, automated upkeep, and coverage of all three platforms; hold the work to that.

## Consequences

- CSS cannot reach behaviour. About 40 JavaScript modules in 161 branch on the pref (reported for 161.0b2; 42 counted in its archives), among them `UrlbarView`, `UrlbarInputBase`, `SearchModeSwitcher`, `tab-hover-preview`, `tabgroup-menu`, `panelUI`, `CustomizableUI`, and `CustomizeMode`. What cannot be restored is stated publicly ([distribution](distribution.md)) and listed in the [project topic](../topics/project.md).
- UI added after 161 has no Proton counterpart. The reference is silent there, so an agent has to choose a look and record the choice where users can see it.
- Work done on Linux alone misses part of the scope: Nova changes inherited colours on Windows and macOS but not on Linux ([measurement](../topics/measurement.md)).

## Material alternatives

- **Firefox ESR 153 as the reference.** It keeps Proton until about September 2027 (third-party reporting, not confirmed against Mozilla sources). It is an alternative for users, not a reference: it differs from current Firefox by every unrelated change since 153, which a comparison would misreport as Nova differences.
- **Mozilla's own answer** is colour-only "Classic Themes" and Compact Mode (third-party reporting), neither of which restores shapes or spacing.
