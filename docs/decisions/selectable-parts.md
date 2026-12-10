---
type: Architecture Decision
title: Selectable parts of the restore
description: How the restore is offered as two parts, the look and the icons, that the pipeline checks alone and together and the site's picker assembles in the visitor's browser from checked files, with the marker per stylesheet, and why exact parts per area of the window were rejected; read before changing the parts, their check, the markers, or the picker.
decision_status: pending
status: draft
---

# Decision: selectable parts of the restore

The owner decided on 2026-12-10 that visitors can choose parts of the restore, that their browser assembles the download from finished files the pipeline checked, and that for now the parts are "Proton look" and "Proton icons" ([distribution](distribution.md)). How that is built is the agent's choice, recorded here on 2026-12-10 and built with it; the owner has not confirmed it.

## Decision and rationale

### The choices

| Choice | `userChrome.css` | `userContent.css` | Folder of the check |
|---|---|---|---|
| Both, the default | the whole restore's | the whole restore's | `chrome/` |
| Proton look | the whole restore's | without rules | `chrome-look/` |
| Proton icons | without rules | the whole restore's | `chrome-icons/` |

- **A part is one stylesheet.** The look is `userChrome.css` byte for byte, and the icons are `userContent.css`. So a choice of one part needs no new rules, only a sheet left empty. `src/restore/choices.ts` holds the parts, their labels, and the choices.
- **A sheet without rules** keeps the licence header and one comment naming the part not chosen. `userChrome.css` also keeps the `@layer` statement and both marker layers, so the canary of the layer order stays in every download. Every zip holds both sheets, so that unpacking it replaces an older one.
- **Neither ticked is refused** by the site, since such a zip would change nothing.

### Markers

- **The marker names `userChrome.css` alone.** It used to hash both sheets. A download of one part would then carry a marker that names a file it does not ship.
- **No marker in `userContent.css`.** Firefox applies that sheet to web pages too, so a property there would let any site detect Yesterfox. Reading one from chrome also proved unreliable on 161.0 and 162.0 (Linux, 2026-12-10). SVG documents loaded into a non-remote `<browser type="content">` got `userContent.css` on some loads and `userChrome.css` on others in the same session. Which URL worked changed with the order of the loads, for no reason found. HTML and `data:` pages never fired their load event.
- **So `userContent.css` proves itself otherwise:**
  - by its SHA-256 in the check's summary, which the site compares;
  - by what it does: the icons alone must pass rule (ii), and the look alone must draw every icon as 162.0 does.
- **The look and the whole restore share a marker,** and so do the icons alone and any `userChrome.css` without rules. A capture cannot tell those apart by the marker. What tells them apart is the icon drawings, judged in browsers of their own.

### The check

The whole restore keeps its full check, unchanged. Each choice of one part is judged within the target only, in `src/verify/choices.ts`:

- **The look alone, in the window:** in the default state of every scene, the window equals the target with the whole restore exactly: the same elements, properties, values, boxes, and window size (`sameWindow`).
- **The look alone, in the icons:** at every URL the icon check draws in the target, the drawing equals the target's without a restore exactly (`leftAlone`). A URL that the target draws blank or not at all fails, since nothing would be measured there.
- **The icons alone, in the window:** in the default state of every scene, the window equals the target without a restore exactly.
- **The icons alone, in the icons:** rules (i) to (v) and (vi) of the icon check, with the drawings of the icons alone in place of the whole restore's. Accepted entries apply as for the whole restore.
- **No vacuous pass:** `sameWindow` also requires that the whole restore changes the window in that scene. Without it, two captures that both show nothing would pass.

**Why default states and the target only:**

- The look's `userChrome.css` is the whole restore's byte for byte. The icons' `userChrome.css` holds only marker rules.
- `userContent.css` reaches the main window only through the drawings of images and their intrinsic sizes. The icon rules never touch the root `svg` element's size. The drawings are judged by the icon batches, and the sizes by the window captures.
- The other states differ only in what `userChrome.css` does, which is the whole restore's or nothing, and in nothing the icons see: the document that an icon is knows nothing of the window's density, and asks for the colour scheme only for what is not drawn ([restore check](../topics/restore-check.md#icons-and-image-urls)).
- For the same reasons the No-op on 161, the load check of `userChrome.css`, and the check that every image URL loads carry over from the whole restore. Each covers the same files.

**What it costs:** 10 more browsers, 86 in all.

- 2 browsers in one icon batch, after the target's icons.
- 8 window captures, in 2 batches of 4 after the scenes.
- On a Linux desktop (2026-12-10) the icon batch took 3.3 s and each window batch 11.6 to 12.7 s, so 27 to 29 s in all. The whole check took 4 min 15 s there, and 4 min 47 s while the machine was busy with other work, against 3 min 45 s to 4 min 0 s with 76 browsers before.
- The hosted runners' figures are in their `browsers.json` after the first Reference run.

### The site

- **Without script, every link gives the whole restore,** as before. The checkboxes are hidden until the picker shows them, both ticked.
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

- **A simpler route (owner decides; in the [roadmap](../roadmap.md)).** With two parts there are only three zips. The pipeline could publish all three and let CSS `:has()` pick the link, which keeps the site without script and nothing in the browser. The owner's decision names assembly in the browser, so this design follows it.
- **Exact windows across browsers** held in all four scenes on Linux. Hosted Windows and macOS show it in their first Reference run.
- **"Proton icons" covers only drawings inside files.** Where Nova names another file than Proton through a `url()` in a chrome rule, the look brings Proton's file back, and the icons alone keep 162.0's choice there. The site says so beside the checkboxes.
- **The "not restorable" list describes both parts together.** For example, "icons that Nova redrew are Proton's again" is untrue of the look alone. The site says so beside the checkboxes instead of changing the list.
- **A stored zip is larger** than a deflated one: about 3.1 MB for the look on Linux, against about 0.28 MB for the deflated zip of the whole restore. The browser assembles it locally; what it fetches is the stylesheets and the licence.
- **Shared colours with parts for shapes** is being measured as the next trial ([distribution](distribution.md)).
