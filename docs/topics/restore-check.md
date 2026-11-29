---
type: Project Topic
title: Restore check
description: What npm run verify:restore enforces on the generated restore, what its reports hold, the results per system, and what the check cannot see; read before changing the check, its lists of known and unrestored differences, or relying on a pass.
paths:
  - 'src/verify/restore.ts'
  - 'src/verify/loaded.ts'
  - 'src/verify-restore.ts'
  - 'tests/verify/restore.test.ts'
  - 'tests/verify/loaded.test.ts'
---

# Restore check

`npm run verify:restore` (`src/verify-restore.ts`) generates the restore from the pinned build on this system, installs it there, and judges what it does. The reference build is the one place where Nova is the only thing that differs from Proton. The comparisons and their names are defined in [verification by measurement](../decisions/measured-verification.md).

## What is enforced

Once, with Nova and the restore (`src/verify/loaded.ts`):

- **Firefox loaded every declaration as written.** For each longhand property and each token, the number of blocks of declarations that declare it must be the same in the written stylesheet and in what Firefox parsed from `userChrome.css`. This caught a selector that Firefox rejected on Windows only.

In each of the three states, from four captures (Proton and Nova, each with and without the restore; `assessRestore` in `src/verify/restore.ts`):

- **The restore changes nothing on Proton.**
- **Every token has Proton's value on every element,** on Proton and on Nova alike. The captures record every token the restore bears on, asked for by name. This is what catches a wrong restore whose effect is not visible in the captured states.
- **The known differences are put back:** `RESTORED`, the four sentinels of the instrument check. The page shadow is the one that only the property part restores.
- **Everything else Nova changes is put back,** except on the elements listed in `NOT_RESTORED` (the sidebar's box, outline, splitter, header, and one list in its header).
- **The restore changes nothing that Nova had not.**
- **The parts left to Nova have Nova's tokens.** Elements inside a part listed in `src/generate/structure.ts` are marked in the captures and exempt from everything above, since on Proton they have Nova's tokens under Proton's rules.

`NOT_RESTORED` stands in for the accepted-differences file until that exists ([later targets](../decisions/later-targets.md)). An entry is a claim to users that something is not restored: add one only with the reason, and add it to the list in the [project topic](project.md).

## Reports

In `out/restore/`: `summary.json` (counts per state and every problem found), `remaining-<state>.json` (what still differs, as elements' own differences, and side effects), `derivation.json` (what the generator could not carry over, left alone, or substituted), `probe.json`, and the `chrome/` folder itself.

## Results

On hosted runners with the 161.0 release (2026-11-29), as elements with differences of their own against Proton: with Nova alone, with the token part, and with both parts.

| System | Default | Compact | Dark |
|---|---|---|---|
| Linux | 283, 72, 4 | 318, 68, 4 | 279, 71, 3 |
| Windows | 362, 71, 3 | 394, 67, 3 | 354, 73, 5 |
| macOS | 378, 71, 3 | 384, 67, 3 | 370, 73, 5 |

What remains is the same on all three systems: the elements of `NOT_RESTORED`. The restore changes nothing on Proton and moves no box.

## What the check cannot see

- **Only the idle main window is captured** ([measurement](measurement.md)). The property rules are derived for all states but checked in one. Every defect an independent review found was outside it: a notification bar in split view that lost its borders and background, an element in the open URL bar that an inline style should have hidden, and rows of the open URL bar's results broken into three lines.
- **Numbers can hide a broken layout.** The broken result rows were seen in a screenshot, not in the comparison, where differing element keys hid them. Look at a screenshot of a state before trusting its numbers.
- **The check passes for wrong generators.** The review mutated the generator 21 ways. Nine mutants gave the same counts as the right generator: the colour group's replay dropped, either order of layers reversed, important layers below normal ones, no restriction to the document, no `@-moz-document`, and the replay of Firefox's important declarations, of shadow hosts, or of pseudo-elements dropped. The idle window exercises none of these; only unit tests cover them.
- **States measured once by that review and clean** for the property part, as changes to Proton, side effects, and values that are neither design's: app menu, sidebar open, pinned and grouped tabs, hover locks, customize mode; also the find bar and `(prefers-contrast)` for token values. With the URL bar's results open, the only such values are positions and sizes around the list. With vertical tabs they are inside `sidebar-main`, which was not probed. None of these states is in the check.
- **Themes.** With the built-in Alpenglow theme the token part changes about 190 values on Proton itself ([roadmap](../roadmap.md)).
