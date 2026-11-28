# Yesterfox handoff

Yesterfox gives people the previous Firefox look on current Firefox without writing CSS themselves. The first target is the pre-redesign "Proton" look on top of the "Nova" redesign that shipped in Firefox 157.

This file is the starting brief for the agent that builds the project. Nothing is implemented yet: the repository contains only this file. Once the project has its own README and docs, move what is still true into them and delete this file.

Written 2026-11-28. Dates and version numbers below are as of that day. Each claim about Firefox is labelled by how it is known; the [Evidence](#evidence) section explains the labels.

## Do this first: pin Firefox 161 and capture the Proton reference

This project defines "Proton" as Firefox 161 with `browser.nova.enabled = false`. Firefox 161 is reported to be the last release that still honours that pref, so it is the newest build in which the old and new designs can be compared with nothing else changed. Everything else in the project depends on this reference, which is why it comes first.

The capture does not expire as long as the pinned build stays obtainable, so secure the build before anything else:

1. Pin an exact 161.x release build per OS (Linux, Windows, macOS). Record its download URL and SHA-256 in the repository. `https://archive.mozilla.org/pub/firefox/releases/161.0/` served Linux builds on 2026-11-28 (observed), and the same archive still served 160.0 and 153.0esr.
2. Confirm on that build that the pref still switches designs. This was observed on 160.0 and 161.0b2; the 161.0 release itself was not tested.
3. Capture on Linux first, idle main window, default theme. Then add interactive states, then the other themes and densities, then Windows and macOS. Settle the fixture format on the first capture before widening it.

Capture these from the pinned build, running its binary rather than any system Firefox:

- **Styles:** computed styles, geometry, and custom-property (design token) values for the browser UI, with the pref off and with it on.
- **Icons:** the Proton glyphs. Many SVGs are reported to hold both designs in one file (for example `<g class="proton">` and `<g class="nova">` switched by an in-file `@media -moz-pref(...)`), so extract the Proton variant into standalone files.
- **CSS:** the Proton rules, reported to sit in blocks under `@media not -moz-pref("browser.nova.enabled")` and in Proton-only files such as `urlbar/view-proton.css`, inside the build's `omni.ja` archives.

The reference eventually needs more than the idle window: hover and active states, open menus, panels, context menus, the customise view, vertical tabs, dark theme, and compact density.

Extracted Firefox CSS and SVGs are MPL-2.0. Commit them with an MPL-2.0 `LICENSE` file and their original licence headers intact; the repository is public, so committing them is publishing them.

## Owner and operating model

- The owner does not use the output and does not maintain the project by hand. The project is fully agent-managed: agents implement, review, merge, and release. The owner steps in only when they notice a problem.
- Users report problems through GitHub issues. Nobody on the owner's side uses the result daily, so automated verification is the main defence against regressions.
- The repository is public.
- When a question below is marked "owner decides", ask the owner directly if they are present in the session. Otherwise open a GitHub issue for it and continue with work that does not depend on the answer.

## Settled direction

1. **Scope:** restore Proton on Nova. Restoring older designs is a possible later ambition, not a current goal.
2. **One preset first:** ship a single "full Proton" restore. Per-component toggles wait until issues ask for them, because the reference only defines full Proton and partial combinations cannot be verified against it.
3. **Derive, don't hand-write:** generate the restore mechanically from the Firefox 161 reference: token overrides first, then a short list of residual rules for what tokens do not cover, then icon remaps to bundled Proton SVGs.
4. **Output is a folder, not one file:** icons cannot be restyled from CSS, so the download is a `chrome/` folder (`userChrome.css` plus assets) for the Firefox profile. It requires `toolkit.legacyUserProfileCustomizations.stylesheets = true` in `about:config`.
5. **Generation runs in CI:** the restore is built by the pipeline, not in the user's browser. Build it separately for each supported Firefox version, at least the current release and the current beta.
6. **Distribution is a static site:** no backend. It offers the downloads with install instructions per OS.
7. **Verification is the core:** a harness drives headless Firefox, measures the UI, and asserts that Nova plus the generated restore matches the pinned 161 Proton reference within tolerance. Compare measurements, not pixels; "tab height expected 36, got 32" is actionable, a pixel diff between two Firefox versions never is.
8. **Maintenance loop:** scheduled CI runs the harness against Beta and Nightly. A regression opens an issue with the measurement diff; an agent fixes the generator or residual rules and merges.
9. **Platforms:** Linux, Windows, and macOS are all in scope from the first release.
10. **Name:** Yesterfox. Keep "Firefox" out of the project name and describe it as "for Firefox", as other projects in the ecosystem do; this is intended to reduce trademark risk.

## State what cannot be restored

CSS cannot reach behaviour. About 40 JS modules in 161.0b2 are reported to branch on the Nova pref, including `UrlbarView`, `UrlbarInputBase`, `SearchModeSwitcher`, `tab-hover-preview`, `tabgroup-menu`, `panelUI`, `CustomizableUI`, and `CustomizeMode`. Publish a "not restorable" list alongside the download, and keep it accurate as the project learns more.

UI added after 161 has no Proton counterpart. The reference is silent there, so the agent has to choose a look; record those choices where users can see them.

## Evidence

Three levels of confidence are used in this document. "Observed" was seen directly while scoping. "Reported" by the independent check was measured by a second agent and not re-run. Third-party coverage is news and forum reporting that was not confirmed against Mozilla sources.

### Observed while scoping (Linux, Firefox 160.0 and 161.0b2)

- Headless Firefox on a temporary profile accepts Marionette commands in chrome context: script execution against the browser UI document and UI screenshots both work.
- A `userChrome.css` in that profile is applied under headless. A rule setting `border-radius: 0` on `.tabbrowser-tab .tab-background` showed in the computed style and in the screenshot.
- The Nova pref changes measurements in both versions. For `.tabbrowser-tab[selected] .tab-background`:

  | | border-radius | margin-block | height |
  |---|---|---|---|
  | Nova on | 24px | 6px | 32px |
  | Nova off | 8px | 4px | 36px |

- Automation mode paints the URL bar with a striped "remote control" indicator, which contaminates URL-bar screenshots. Whether it also changes the computed styles or geometry of `#urlbar` is unknown; check before trusting URL-bar measurements. No workaround was tested.

### Reported by an independent check (Linux, 161.0b2, idle main window, default theme; not re-run)

- The UI document has 3,444 elements with Nova on and off; only 2 differ structurally, both under `#searchmode-switcher-panel-list-urlbar`.
- 2,215 elements differ in computed style, across 570 custom properties.
- A `userChrome.css` of 437 `:root { --token: <Nova-off value> !important }` rules reduced the differing elements to 105, with 27 geometry mismatches. Why 437 rules rather than 570 was not recorded. The remainder clustered in the sidebar panel header, tab-group editor, `#urlbar`, tab preview panel, and app-menu button.
- Selectors in `userChrome.css` match elements inside shadow trees: a test outline rule applied to 48 `scrollbox` elements in shadow roots. About half the differing elements are in shadow trees.
- 208 of 1,154 SVGs switch glyphs internally on the pref.
- The unpacked `omni.ja` files carry 111 `@nova-cleanup(...)` markers on Proton code paths, and hold the Proton CSS as described in the first section.
- About 40 JS modules branch on the pref.
- The on/off difference was 548 elements in 160 and 2,215 in 161. The cause was not investigated.

### Reported by third-party coverage (not confirmed against Mozilla sources)

- Firefox 161 went to release on 2026-11-24 and is the last release honouring the pref. The pref is locked in 162 Nightly, and 162 is due 2026-12-08.
- Mozilla's own answer is colour-only "Classic Themes" and Compact Mode, neither of which restores shapes or spacing.
- ESR 153 keeps Proton until about September 2027. It is an alternative for users, not a suitable reference: it differs from current Firefox by every unrelated change since 153, which a measurement diff would misreport as Nova differences.

## Harness recipe that worked (Linux only, 160.0 and 161.0b2)

Launch the Firefox binary under test with a fresh profile and these settings:

```sh
MOZ_HEADLESS=1 MOZ_HEADLESS_WIDTH=1280 MOZ_HEADLESS_HEIGHT=800 \
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 \
/path/to/firefox --marionette --no-remote --profile "$PROFILE"
```

`$PROFILE/user.js`:

```js
user_pref("marionette.port", 2931);
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("browser.nova.enabled", false); // true for the Nova-on run
```

The stylesheet under test goes in `$PROFILE/chrome/userChrome.css`.

Without `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`, switching to chrome context fails with "System access is required".

Marionette speaks length-prefixed JSON over TCP: each message is `<byte length>:<json>`. The server sends a greeting on connect. A request is `[0, id, name, params]` and a response is `[1, id, error, result]`. The commands used were:

| Command | Params | Result |
|---|---|---|
| `WebDriver:NewSession` | `{"capabilities": {}}` | session |
| `Marionette:SetContext` | `{"value": "chrome"}` | |
| `WebDriver:ExecuteScript` | `{"script": "...", "args": []}` | `result.value` |
| `WebDriver:TakeScreenshot` | `{"full": false}` | base64 PNG in `result.value` |
| `Marionette:Quit` | `{"flags": ["eForceQuit"]}` | |

In chrome context the script runs in the browser window, so `document.querySelector`, `getComputedStyle`, `getBoundingClientRect`, and `Services.prefs` are available. One configuration took about 20 seconds. A raw socket client was enough; an existing Marionette or WebDriver client is equally fine.

## Existing projects

Hand-maintained Proton restore themes appeared in the weeks before this was written. No generator or verified, auto-maintained restore was found.

| Project | Notes as of 2026-11-28 |
|---|---|
| [JibsouX/firefox-proton-anti-nova-theme](https://github.com/JibsouX/firefox-proton-anti-nova-theme) | CSS plus icons, macOS-first, the most stars of the three at the time |
| [lokulin/firefox-de-nova](https://github.com/lokulin/firefox-de-nova) | Written against 161, Windows, 190 SVGs |
| [cnieuweboer/Firefox-Nova-to-Proton](https://github.com/cnieuweboer/Firefox-Nova-to-Proton) | Single file, self-described as incomplete |

A static theme already serves "give me Proton back". Yesterfox is worth building for verified fidelity, automated upkeep, and coverage of all three platforms; hold the work to that.

## Open questions

None of these were decided. Each says who decides.

- **How an agent is woken by a regression (owner decides).** CI can detect a regression and open an issue. What starts an agent on that issue, with which credentials, and at whose cost is not chosen, and it involves secrets and spend. Build the detection half without waiting for the answer.
- **Licence for the project's own code (agent decides).** Recommended: MPL-2.0 throughout, matching the extracted assets.
- **Guards on unattended merges (agent decides).** Recommended: treat the 161 reference fixtures as immutable once settled (CI fails if a change touches them), and require before/after screenshots in every fix so a passing diff reached by over-fitting rules is visible.
- **Implementation stack and site hosting (agent decides).** Not discussed. GitHub Pages is the obvious default for a static site in a public repository.
- **Windows and macOS feasibility (agent investigates).** Nothing was run on either. Check that hosted CI runners can run the harness and that the UI renders there as it does for real users (title bar, window controls, native menus).
- **Linux packaging variants (agent decides).** Flatpak and Snap keep profiles in different locations; install instructions need to cover them.
- **Interactive states (agent investigates).** Hover, active, and open-popup states have to be scripted to be measured. How far that can go is unknown.
- **What 162 removes (agent investigates).** Whether 162 only locks the pref or already deletes Proton code, and why the on/off difference grew between 160 and 161, both affect how fast the residual rule list will need to grow.

Record each decision in the project's docs when it is made.
