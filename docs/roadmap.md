---
type: Roadmap
title: Roadmap
description: What is built, what comes next and in which order, and the open questions with who decides each; read to choose the next piece of work or before answering a question that is not settled.
---

# Roadmap

Nothing is shippable yet. The restore has only been applied to Firefox 161 with Nova switched on, which is a test bed, not a version anyone needs it for. Update this file when a step is finished or a question is answered; move what was learned into the topic or decision that owns it, and keep only what is still ahead here.

## Built

- Pinned Firefox 161.0 builds that launch headless on Linux, Windows, and macOS ([Firefox builds](topics/firefox-builds.md)).
- Capture, compare, and the instrument check ([measurement](topics/measurement.md)).
- The restore's token part and property part, reviewed independently, with the restore check ([restore generation](topics/restore-generation.md), [restore check](topics/restore-check.md)). In the idle window on 161 the restore matches Proton everywhere except the sidebar.

## Next, in order

1. **More states in the restore check.** Every defect the last review found was outside the idle window. Start with the URL bar's results open and split view with a notification bar, which would have caught two of its findings. That review scripted about 30 states.
2. **The sidebar.** Its box, outline, splitter, and header keep Nova's look because their Proton rules take tokens that may hold a reserved colour ([user stylesheets](topics/user-stylesheets.md)). Two routes, neither built: state such a rule with the keyword written out under a style query for the exact keyword, where the token is the rule's only `var()` and all the token's values are a bare keyword or free of one; or register the tokens only under `(-moz-native-theme) or (forced-colors)` and leave them to Firefox there, which needs themes among the measured states first.
3. **One reading of the stylesheets for both generator parts,** before a third part is added: a shared walk of the sheets (the parts disagree on `@starting-style`, `a or nova`, and layers for important declarations), a `deriveRestore` that owns what the restore consists of and lets a part carry files into the marker, and the probe split into the sheets and the facts about the build's CSS engine.
4. **Icons.** Known so far, from the 161.0b2 archives (reported unless noted): 208 of 1,154 SVGs switch glyphs internally on the pref, many holding both designs in one file (`<g class="proton">` and `<g class="nova">` switched by an in-file `@media -moz-pref(...)`). All 208 carry the same `<style>` block, and deleting the `@media -moz-pref` block inside it leaves the Proton glyph visible without editing the XML; nine files nest the groups differently. Icons cannot be restyled from CSS, so the Proton variants ship as files in the `chrome/` folder. Whether an icon renders needs a pixel probe ([verification by measurement](decisions/measured-verification.md)), the files need their licences checked ([licences](decisions/licence.md)), and the second pref needs confirming ([distribution](decisions/distribution.md)).
5. **A target other than 161** ([later targets](decisions/later-targets.md)). Needs the element-key and moving-target questions below answered first. Mozilla's release data listed 162 for 2026-12-04.
6. **The accepted-differences file, the published restore, and the site** ([distribution](decisions/distribution.md)).
7. **Scheduled runs against Beta and Nightly** that open an issue on a regression, with a keepalive ([later targets](decisions/later-targets.md)).

## Open questions

Each says who decides. For "owner decides", see the [operating model](decisions/operating-model.md). Record each answer in the decision or topic that owns it and remove the question here.

- **Installed themes (owner decides, before the first release).** An `!important` token override on `:root` beats the values that theme code sets, so installed themes lose some colours under the restore. With the built-in Alpenglow theme the token part changes about 190 values on Proton itself (reported). How the generator keeps theme colours is undecided.
- **How an agent is woken by a regression (owner decides).** CI can detect a regression and open an issue. The owner agreed on 2026-11-28 that an agent will be woken, and will decide what starts the agent, with which credentials, and at whose cost. Build the detection half without waiting for the answer.
- **Guards on unattended merges (agent decides; partly built).** The instrument check and its recorded lists exist. Still to do: make CI fail when a change touches the recorded lists or the sentinels without saying so, require before-and-after screenshots in every fix so that over-fitted rules are visible, and have the owner require the checks on `main` through branch protection.
- **Element keys across versions (agent investigates).** Keys count position among same-tag siblings ([measurement](topics/measurement.md)). Measure how often an inserted element makes one key pair two different elements from 161 to 162 and 163, and decide between less shift-prone positions and an identity hint per element, before a target other than 161 is compared and before keys are written into an accepted-differences file.
- **Moving targets (agent investigates).** Release, Beta, and Nightly builds have no fixed hash to pin, so they need a resolver that produces a pin at run time; record the build ID in every report. The macOS bundle name of Nightly may differ from `Firefox.app`.
- **Pseudo-elements (agent decides).** Captures do not record `::before` and `::after`. Decide at the gate whether they must. No difference lived only in a pseudo-element in the idle window (reported).
- **Windows and macOS fidelity (agent investigates).** Whether the headless UI there matches what real users see (title bar, window controls, native menus) is unknown. Compare a headless capture with a capture from a real window once per system.
- **Interactive states (agent investigates).** Hover, active, and open-popup states have to be scripted to be measured. How far that can go is unknown; step 1 above is the start.
- **Cost of the property part (agent investigates).** About 8,000 replayed declarations for about 700 of Nova's, and a 2 MB stylesheet. Candidates: dropping selectors from the list that another one covers, stating rules with an id or tag name with a short list of their own, and showing more selectors to be about different elements.
- **Other documents (agent decides).** The token rules are not limited to the main window and leak tokens into other windows, such as the Library ([restore generation](topics/restore-generation.md)). Nova's styling of documents other than the main window is not restored at all ([project](topics/project.md)); decide which of them matter to someone who wants Proton back.
- **Why Nova's differences grew between 160 and 161 (agent investigates, low priority).** 548 differing elements in 160 against 2,215 in 161.0b2, counted with custom properties (reported). Not investigated.
