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
- The restore's token part, property part, and icon part, with the restore check; the first two reviewed independently as they were built ([restore generation](topics/restore-generation.md), [restore check](topics/restore-check.md)). On 161 the restore matches Proton everywhere except one element of a notification bar, in the four scenes that are read and checked: the idle window, the URL bar's results open, split view with a notification bar, and the sidebar open. Every icon of the build that is drawn the same each time matches as well.

## Next, in order

1. **A target other than 161** ([later targets](decisions/later-targets.md)). Developer Edition and Nightly come first ([distribution](decisions/distribution.md)). Needs the element-key and moving-target questions below answered first. Mozilla's release data listed 162 for 2026-12-04, with Developer Edition at 162.0b4 and Nightly at 163.0a1 (read 2026-11-30). Six icons need a way of their own there ([restore generation](topics/restore-generation.md)).
2. **Installed themes keep their colours** ([distribution](decisions/distribution.md)), before the first release. An `!important` token override on `:root` beats the values that theme code sets, so installed themes lose some colours under the restore. With the built-in Alpenglow theme the token part changes about 190 values on Proton itself (reported). How the generator keeps them is not designed, and no check runs with a theme.
3. **The accepted-differences file, the published restore, and the site** ([distribution](decisions/distribution.md)).
4. **Scheduled runs against Beta and Nightly** that open an issue on a regression, with a keepalive ([later targets](decisions/later-targets.md)).

## Open questions

Each says who decides. For "owner decides", see the [operating model](decisions/operating-model.md). Record each answer in the decision or topic that owns it and remove the question here.

- **Outside contributions (owner decides, when the first one arrives).** A pull request from a fork gets only the gate and cannot be merged as it is ([branches and merging](decisions/branching.md)). Whether an agent may take one in, and how its commits get measured, is not decided.
- **How an agent is woken by a regression (owner decides).** CI can detect a regression and open an issue. The owner agreed on 2026-11-28 that an agent will be woken, and will decide what starts the agent, with which credentials, and at whose cost. Build the detection half without waiting for the answer.
- **Trying a check rule on another system's data (agent decides).** The report artifacts hold every difference behind a problem, but not the captures, so a changed rule of the check can only be tried on Windows and macOS by pushing it; two rounds were lost that way. Uploading the captures, or a small command that replays `assessRestore` from them, would close this.
- **Guards on unattended merges (agent decides; partly built).** The instrument check and its recorded lists exist. Still to do: make CI fail when a change touches the recorded lists or the sentinels without saying so, and require before-and-after screenshots in every fix so that over-fitted rules are visible. `main` requires the checks since 2026-11-29 ([branches and merging](decisions/branching.md)).
- **Element keys across versions (agent investigates).** Keys count position among same-tag siblings ([measurement](topics/measurement.md)). Measure how often an inserted element makes one key pair two different elements from 161 to 162 and 163, and decide between less shift-prone positions and an identity hint per element, before a target other than 161 is compared and before keys are written into an accepted-differences file.
- **Moving targets (agent investigates).** Release, Beta, Developer Edition, and Nightly builds have no fixed hash to pin, so they need a resolver that produces a pin at run time; record the build ID in every report. The macOS bundle names of Nightly and Developer Edition may differ from `Firefox.app`. Developer Edition is a build of its own beside Beta; whether their UI differs, so that each needs its own download, is unmeasured.
- **Pseudo-elements (agent decides).** Captures do not record `::before` and `::after`. Decide at the gate whether they must. No difference lived only in a pseudo-element in the idle window (reported).
- **Windows and macOS fidelity (agent investigates).** Whether the headless UI there matches what real users see (title bar, window controls, native menus) is unknown. Compare a headless capture with a capture from a real window once per system.
- **More scenes (agent investigates).** A scene is both read by the generator and checked ([Firefox builds](topics/firefox-builds.md)), and each one so far found something: the notification bar was neither restored nor checked before its scene existed. Candidates, from the states an independent review scripted by hand: the app menu and other panels open, the find bar, pinned and grouped tabs, the tab-group editor, context menus, customize mode, and hover and active states through `InspectorUtils.addPseudoClassLock`. Each scene adds about 40 seconds to a check on Linux, so decide which are worth it; vertical tabs need the scene and the probe both.
- **The results list under a Proton field (agent investigates).** The list that is left to Nova hangs about 9 px wider than the Proton-shaped field on each side ([project](topics/project.md)). Whether its position and width can be fitted to the field without touching its rows is untried.
- **Colours the restore still cannot state (agent investigates).** 37 of Proton's declarations on Linux leave their elements with Nova's rules ([restore generation](topics/restore-generation.md)). The background images that take two tokens, one of which may hold a reserved colour, could be stated under a query if the other `var()` were substituted too; nothing in the checked scenes shows them. With an installed theme or in forced colours the reserved-colour tokens take other values than in any checked state; the queries are derived for those, a review found them right with themes on Linux, and no check covers them. Forced colours are unmeasured.
- **Rules for the inside of a component (agent investigates).** Nine of Nova's rules are not undone because a user stylesheet cannot say "inside this kind of element only" ([restore generation](topics/restore-generation.md)). An untried route: a style query on a marker token set on the host, which is inherited into its tree.
- **Cost of the property part (agent investigates).** About 8,600 replayed declarations for about 700 of Nova's, and a 2.7 MB stylesheet, up from 2.0 MB before two more scenes were read; why three more kinds of element and three more sheets cost that much is not looked into. Candidates: dropping selectors from the list that another one covers, stating rules with an id or tag name with a short list of their own, and showing more selectors to be about different elements.
- **Other documents (agent decides).** The token rules are not limited to the main window and leak tokens into other windows, such as the Library ([restore generation](topics/restore-generation.md)). Nova's styling of documents other than the main window is not restored at all ([project](topics/project.md)); decide which of them matter to someone who wants Proton back.
- **Why Nova's differences grew between 160 and 161 (agent investigates, low priority).** 548 differing elements in 160 against 2,215 in 161.0b2, counted with custom properties (reported). Not investigated.
