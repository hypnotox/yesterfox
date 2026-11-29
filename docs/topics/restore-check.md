---
type: Project Topic
title: Restore check
description: What npm run verify:restore enforces on the generated restore in each scene and state, what its reports hold, the results, and what the check cannot see; read before changing the check, its lists of known and unrestored differences, or relying on a pass.
paths:
  - 'src/verify/restore.ts'
  - 'src/verify/loaded.ts'
  - 'src/verify-restore.ts'
  - 'tests/verify/restore.test.ts'
  - 'tests/verify/loaded.test.ts'
---

# Restore check

`npm run verify:restore` (`src/verify-restore.ts`) generates the restore from the pinned build on this system, installs it there, and judges what it does. It takes about two minutes on a Linux desktop. The reference build is the one place where Nova is the only thing that differs from Proton. The comparisons and their names are defined in [verification by measurement](../decisions/measured-verification.md).

## What is enforced

Once, with Nova and the restore (`src/verify/loaded.ts`):

- **Firefox loaded every declaration as written.** For each longhand property and each token, the number of blocks of declarations that declare it must be the same in the written stylesheet and in what Firefox parsed from `userChrome.css`. This caught a selector that Firefox rejected on Windows only.

In each scene of `SCENES` ([Firefox builds](firefox-builds.md)) and each of the three states, from four captures taken at once (Proton and Nova, each with and without the restore; `assessRestore` in `src/verify/restore.ts`):

- **The restore changes nothing on Proton.**
- **Every token has Proton's value on every element,** on Proton and on Nova alike. The captures record every token the restore bears on, asked for by name. This is what catches a wrong restore whose effect is not visible in the captured scenes.
- **The known differences are put back:** `RESTORED`, the four sentinels of the instrument check, in the idle window only, since their keys name where the elements are there. The page shadow is the one that only the property part restores.
- **Everything else Nova changes is put back,** except on the elements listed in `NOT_RESTORED`: the sidebar's box, outline, splitter, header, and one list in its header, and the icon of a notification bar with the box around it.
- **The restore changes nothing that Nova had not.**
- **The restore adds and removes no element,** and Proton and Nova with the restore have the same elements except inside the parts left to Nova, where Nova's script builds others.
- **The parts left to Nova have Nova's tokens.** Elements inside a part listed in `src/generate/structure.ts` are marked in the captures and exempt from everything else above, since on Proton they have Nova's tokens under Proton's rules.

`NOT_RESTORED` stands in for the accepted-differences file until that exists ([later targets](../decisions/later-targets.md)). An entry is a claim to users that something is not restored: add one only with the reason, and add it to the list in the [project topic](project.md).

## Reports

In `out/restore/`: `summary.json` (counts per scene and state and every problem found), `remaining-<scene>-<state>.json` (what still differs, as elements' own differences, and side effects), `derivation.json` (what the generator could not carry over, left alone, or substituted), `probe.json`, and the `chrome/` folder itself.

## Results

On hosted runners with the 161.0 release (2026-11-29), as elements with differences of their own against Proton, with Nova alone and with the restore, in the default, compact, and dark states:

| System | Idle window | URL bar's results open | Split view with a notification bar |
|---|---|---|---|
| Linux | 283, 318, 279 to 4, 4, 3 | 331, 366, 327 to 4, 4, 3 | 331, 364, 327 to 5, 5, 4 |
| Windows | 362, 394, 354 to 3, 3, 5 | 412, 444, 404 to 3, 3, 5 | 411, 441, 402 to 5, 5, 7 |
| macOS | 378, 384, 370 to 3, 3, 5 | 428, 434, 420 to 3, 3, 5 | 427, 431, 418 to 5, 5, 7 |

What remains are elements of `NOT_RESTORED`. The restore changes nothing on Proton and moves no box that Nova had not moved. With the token part alone, 67 to 73 elements remained in the idle window on every system.

## What the check cannot see

- **Only three scenes are captured** ([measurement](measurement.md)). The property rules are derived for every state of the window but checked in these. Every defect an independent review found was outside the idle window, which is why the other two scenes exist: a notification bar in split view that lost its borders and background, an element in the open URL bar that an inline style should have hidden, and rows of the open URL bar's results broken into three lines. Put back one at a time, the first fails the split-view scene and the other two fail the URL-bar scene, while the idle window passes all three (tried on Linux). The second is now prevented twice, by leaving alike declarations be and by leaving the results to Nova, so undoing only the first of those goes unseen.
- **Numbers can hide a broken layout.** The broken result rows were first seen in a screenshot, not in the comparison of that time, where differing element keys hid them. Look at a screenshot of a scene before trusting its numbers, in all four variants.
- **The check passes for wrong generators.** The review mutated the generator 21 ways. Nine mutants gave the same counts as the right generator in the idle window: the colour group's replay dropped, either order of layers reversed, important layers below normal ones, no restriction to the document, no `@-moz-document`, and the replay of Firefox's important declarations, of shadow hosts, or of pseudo-elements dropped. Whether the two newer scenes tell any of them apart has not been tried; unit tests cover them.
- **States measured once by that review and clean** for the property part, as changes to Proton, side effects, and values that are neither design's: app menu, sidebar open, pinned and grouped tabs, hover locks, customize mode; also the find bar and `(prefers-contrast)` for token values. With vertical tabs such values are inside `sidebar-main`, which was not probed. None of these states is in the check.
- **Themes.** With the built-in Alpenglow theme the token part changes about 190 values on Proton itself ([roadmap](../roadmap.md)).
