---
type: Architecture Decision
title: How the restore is derived
description: The restore for a target is generated mechanically from the stylesheets of the running pinned target and Firefox 161, by undoing the target's Nova rules and replaying Proton's own declarations of 161, on each system's own runner, with Proton's icons drawn anew on Firefox's files; read before changing what the generator reads, how it overrides Nova, or what it leaves alone.
decision_status: active
status: stable
---

# Decision: how the restore is derived

The direction was agreed with the owner on 2026-11-28 and the generator design decided by the owner on 2026-11-29. It is in effect for all three parts, design tokens, standard properties, and icons. Made from 161 alone, the restore was verified on Linux, Windows, and macOS; whether the restore for each target passes on each system is in the [roadmap](../roadmap.md). The choices under "Standard properties" and "What the restore keeps away from" were made by agents while building, after two independent reviews.

## Context

A restore written by hand cannot be kept true as Firefox changes, and nobody maintains this project by hand ([operating model](operating-model.md)). Prototypes on the 161.0 release (Linux, idle window; reported by independent checks, not re-run) showed what a mechanical derivation has to respect. As elements still differing from Proton, with the elements changed on Proton itself after the slash:

| Prototype | Default | Compact |
|---|---|---|
| No restore | 314 | 349 |
| Computed values of the root's tokens (321 rules) | 120 / 0 | 255 / 169 |
| Rules copied from every toolkit and browser file | 1,561 / 1,561 | not run |
| Rules copied only from the sheets the window loads, in load order | 122 / 41 | 122 / 41 |

- Computed token values break Proton's own compact mode; values read from the files keep their density and colour-scheme conditions.
- Which sheets apply is not in the CSS. Copying rules from every file breaks Proton itself; `ai-window-shared.css`, for example, redefines shared tokens on `:root`.
- Most Nova styling sits in `@media -moz-pref("browser.nova.enabled")` blocks that override unconditional base rules, so Proton's value of a property is usually the base rule, not a rule in a `not` block.

## Decision and rationale

- **Derive, don't hand-write.** The restore is generated from the Firefox 161 reference and, for a target, from the target as well (below), in three parts: design-token overrides, rules for standard properties that tokens do not cover, and the icons.
- **The stylesheets come from a probe of the running pinned builds,** 161 and the target, not from the `omni.ja` archives. Only a running browser knows which sheets the window loads, in which order, and in which shadow trees. All 103 texts probed in 161 were byte-identical to archive files.
- **Replay.** For every token under a Nova condition of either polarity, state Proton's own declarations again as written, in Firefox's order and with their other conditions, marked to win over Nova's, and cancel the tokens only Nova has. Rules conditional on other prefs, such as vertical tabs, stay as Firefox wrote them: unwrapping them would force horizontal-tab values on vertical-tab users.
- **Standard properties: undo and replay.** A rule that holds only with Nova cannot be switched off from a user stylesheet, and no value means "what Firefox's other rules give". So each declaration that depends on the pref is undone with `revert !important`, which falls back past Firefox's own sheets to its built-in ones, and above that every declaration Proton makes of the same group of properties is stated again, important, in Firefox's order.
- **Only the elements concerned.** The replayed rules reach only elements that some pref-dependent declaration names, because an important declaration of a user stylesheet also beats inline styles and animations.
- **On a target: undo the target's, fill, replay 161's.** Under the owner's direction for targets after 161 ([later targets](later-targets.md)), the generator reads the target's sheets as well as 161's. It undoes what the target applies of Nova's, and states Proton's declarations of 161 again where the target lacks them or undoes them. `revert` also takes the target's own declarations from the elements it undoes, which no rule of 161 may state again, as with the sidebar's padding that 162 moved from script into its sheet. So between the two, in layers of their own, the target's own declarations of the same properties on those elements are stated again (the fill). The layers run: undo, then fill, then replay, so Proton's replay wins wherever it declares the property on the element, whatever the specificity. Chosen by an agent while building the 162.0 target (2026-12-09); the alternative of putting the fill into the replay's layers let 162's rules win over Proton's on the same element, as a split-view panel's outline width showed.
- **What the restore keeps away from.** Where Proton's rule cannot be stated exactly, or the generator could not read what it would undo, or Proton's rules do not fit what Nova's script builds, the restore leaves those elements as Nova has them instead of guessing. The cases are listed in [restore generation](../topics/restore-generation.md).
- **Refuse what is not modelled.** The generator fails on a form it does not know instead of leaving it out, and reports what it could not carry over.
- **The restore carries all of Proton's drawings and draws them anew** on the file the browser has, in `userContent.css`, which applies inside an SVG image ([user stylesheets](../topics/user-stylesheets.md)). Decided by the owner on 2026-11-30, who did not want to rely on what Mozilla leaves in the files and expects it to be cleaned up: one mechanism for every icon, with no rule that only shows a drawing the file still has, and a shipped file only for an icon that cannot be drawn anew. For the tag icon the faint tint is left out instead; whether the owner prefers a shipped file for that one is an open question ([roadmap](../roadmap.md)). It replaces the icon remaps to bundled Proton SVGs agreed on 2026-11-28, and an agent's interim rule that showed the drawings in Firefox's files. It needs no second pref, and it reaches such a file wherever it is shown, as the pref does. The drawings are Firefox's, so the sheet is under the same licence as they are ([licences](licence.md)).
- **No rule conditional on `browser.nova.enabled` in the output.** Such a rule would be invisible to the check that the restore changes nothing on Proton, and the pref means nothing on later versions.
- **Generation runs in CI, on each system's own hosted runner,** in the job that verifies that build (owner decided 2026-11-29). A developer machine therefore produces the Linux restore only. The restore is built separately for each supported Firefox version ([later targets](later-targets.md)).

## Consequences

- The restore is large and not free: about 2 MB when measured (2.7 MB since more scenes are read, and 3.0 MB for 162.0 on Linux, 6% more than for 161 alone, from the target's own declarations it undoes and fills), a whole-window restyle of about 20 to 28 ms instead of 3 to 5 ms on one Linux machine, and a session restored 0.2 to 0.45 s later. Restyling one tab is unchanged. Nearly all of Proton's declarations in the affected groups are replayed, about 8,000 for about 700 of Nova's.
- An inline style or an animation on an element the restore reaches loses to it. This is checked only in the states the [restore check](../topics/restore-check.md) measures.
- The list of results under the URL bar, the tab-group editor's order, and some rules inside components are not restored ([project topic](../topics/project.md)).
- The restore depends on how Firefox treats user stylesheets, including one behaviour that contradicts the CSS specification; see [user stylesheets](../topics/user-stylesheets.md).
- A redrawn icon is off at its edges in some cases, and the tag icon, which has three paints in a file that offers two elements, lacks a faint tint ([restore generation](../topics/restore-generation.md)). What a later build changes about an icon's URL or the paths in it has to be looked up in that build.
- The restore takes up the profile's `userContent.css` as well as its `userChrome.css`.

## Material alternatives

- **Shipping Proton's SVG files and pointing every use at them.** Independent of what Mozilla does to the files. But every use in every stylesheet and script-built `<img>` has to be found and overridden, in each version, documents other than the main window keep Nova's icons, and a copied icon stays black without a second pref that users would have to set (reported, for a file in the profile and for `data:`).
- **Showing the drawings that Firefox's files still hold.** Two rules for all icons, and exact. It works in 162 and 163 for 202 of the 208, and fails for each drawing that Mozilla removes, which it was seen to do.
- **Computed token values on the root,** and **rules copied from the files without a probe:** see the table above.
- **Stating each replayed rule with its own list of the elements concerned:** the stylesheet came to 40 MB.
- **`@scope` in place of nesting** for the replayed rules: about twice as slow to restyle.
- **Registering Firefox's colour tokens with `@property`** so that reserved colours resolve: tried and set aside, because it changes how themed toolbars and sidebars pick light or dark colours. A style query for the exact keyword does the job instead, for the rules it can be shown to be right for ([user stylesheets](../topics/user-stylesheets.md)).
