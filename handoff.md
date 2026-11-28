# Yesterfox handoff

Yesterfox gives people the previous Firefox look on current Firefox without writing CSS themselves. The first target is the pre-redesign "Proton" look on top of the "Nova" redesign that shipped in Firefox 157.

This file is the starting brief for the agent that builds the project. Nothing is implemented yet: the repository holds this file and the project scaffold (licence, README, agent guide, TypeScript tooling, CI gate). Once the project has its own README and docs, move what is still true into them and delete this file.

Written 2026-11-28 and updated the same day with the setup session's decisions and findings. Dates and version numbers below are as of that day. Each claim about Firefox is labelled by how it is known; the [Evidence](#evidence) section explains the labels.

## Do this first: pin Firefox 161 and capture the Proton reference

This project defines "Proton" as Firefox 161 with `browser.nova.enabled = false`. Firefox 161 is reported to be the last release that still honours that pref, so it is the newest build in which the old and new designs can be compared with nothing else changed. Everything else in the project depends on this reference, which is why it comes first.

The capture does not expire as long as the pinned build stays obtainable, so secure the build before anything else:

1. Pin an exact 161.x release build per OS (Linux, Windows, macOS). Record its download URL and SHA-256 in the repository. `https://archive.mozilla.org/pub/firefox/releases/161.0/` served builds for all three systems on 2026-11-28 (observed): `linux-x86_64/en-US/firefox-161.0.tar.xz`, `win64/en-US/Firefox Setup 161.0.exe` and `.msi`, and `mac/en-US/Firefox 161.0.dmg` and `.pkg`, with `SHA256SUMS` at the release root. The pins are in `src/firefox/pins.ts`; the `.tar.xz`, `.exe`, and `.dmg` downloads matched their published hashes. No 161.0.1 existed that day. The same archive still served 160.0 and 153.0esr.
2. Confirm on that build that the pref still switches designs. This was observed on 160.0 and 161.0b2, and on the 161.0 release on Linux, Windows, and macOS (`npm run smoke`, run by the Smoke workflow).
3. Capture on Linux first, idle main window, default theme. Then add interactive states, then the other themes and densities, then Windows and macOS. Settle the fixture format on the first capture before widening it.

Capture these from the pinned build, running its binary rather than any system Firefox:

- **Styles:** computed styles, geometry, and custom-property (design token) values for the browser UI, with the pref off and with it on.
- **Icons:** the Proton glyphs. Many SVGs are reported to hold both designs in one file (for example `<g class="proton">` and `<g class="nova">` switched by an in-file `@media -moz-pref(...)`), so extract the Proton variant into standalone files.
- **CSS:** the Proton rules, reported to sit in blocks under `@media not -moz-pref("browser.nova.enabled")` and in Proton-only files such as `urlbar/view-proton.css`, inside the build's `omni.ja` archives. Those blocks are the smaller part: most Nova styling sits in `@media -moz-pref("browser.nova.enabled")` blocks that override unconditional base rules, so the Proton value of a property is often the base rule, not a rule in a `not` block (see [Observed during setup](#observed-during-setup-linux-1610b2-developer-edition)).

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
4. **Output is a folder, not one file:** icons cannot be restyled from CSS, so the download is a `chrome/` folder (`userChrome.css` plus assets) for the Firefox profile. It requires `toolkit.legacyUserProfileCustomizations.stylesheets = true` in `about:config`. A second pref, `svg.context-properties.content.enabled = true`, is reported to be needed for the bundled icons to take the toolbar colour; confirm on the pinned release build when icons are built.
5. **Generation runs in CI:** the restore is built by the pipeline, not in the user's browser. Build it separately for each supported Firefox version, at least the current release and the current beta.
6. **Distribution is a static site:** no backend. It offers the downloads with install instructions per OS.
7. **Verification is the core:** a harness drives headless Firefox, measures the UI, and asserts that Nova plus the generated restore matches the pinned 161 Proton reference within tolerance. Compare measurements, not pixels; "tab height expected 36, got 32" is actionable, a pixel diff between two Firefox versions never is.
8. **Maintenance loop:** scheduled CI runs the harness against Beta and Nightly. A regression opens an issue with the measurement diff; an agent fixes the generator or residual rules and merges.
9. **Platforms:** Linux, Windows, and macOS are all in scope from the first release.
10. **Name:** Yesterfox. Keep "Firefox" out of the project name and describe it as "for Firefox", as other projects in the ecosystem do; this is intended to reduce trademark risk.
11. **Licence (owner decided 2026-11-28):** the project's own code is AGPL-3.0-only, as in the owner's other public projects. Extracted Firefox files and the shipped `chrome/` folder as a whole are MPL-2.0. MPL 2.0 lists AGPL 3.0 as a Secondary License, and no file in the unpacked 161.0b2 archives carries the "Incompatible With Secondary Licenses" notice (observed).
12. **Stack (owner decided 2026-11-28):** TypeScript run directly by the current Node LTS with no build step, for the harness, extractor, generator, comparator, and site build. `postcss` for CSS, `fflate` for `omni.ja`, and a small in-repo Marionette client; add each dependency when code first uses it. Vitest, Biome, and `tsc --noEmit` form the gate (`npm run check`). Dependencies are locked: `package-lock.json` is committed and CI installs with `npm ci`, so a scheduled failure means Firefox changed, not a dependency. The site is built by a small script with no framework.
13. **Hosting (owner decided 2026-11-28):** GitHub Pages.
14. **Repository workflow (owner decided 2026-11-28):** the project will adopt the owner's `awf` workflow tool, but only after changes the owner is planning to it have landed. Until then there is no `docs/` directory and decisions are recorded here.
15. **Verification workflow (owner agreed in outline 2026-11-28):**
    - Three building blocks. *Generate* reads the unpacked builds and the project's rule files and writes the restore. *Capture* starts one Firefox in one configuration and writes its measurements to a file. *Compare* is a pure function from two captures to a list of differences.
    - Token overrides and Proton-only rules are read from the build's files as written, so they keep their theme and density conditions. A running Firefox finds what still differs and always verifies.
    - Five comparisons: *Noise* (Proton against Proton, must be empty), *Scope* (target without the restore against Proton), *Remaining* (target with the restore against Proton), *Gate* (Remaining minus accepted differences, must be empty), and *No-op* (Proton with the restore against Proton, must be empty).
    - Discovery is the Scope and Remaining reports as a CI artifact and never fails a build. Verification is Noise, Gate, and No-op, on pull requests, on a schedule against Beta and Nightly, and before publishing.
    - The reference is captured live from the hash-pinned 161.0 build in the same job as the target, not read from committed fixtures.
    - One accepted-differences file lets the gate pass and is published as the "not restorable" list. The gate also fails when a listed entry no longer differs.
    - The first target is Firefox 161 with Nova on.

    An independent check then tested this design, and the owner approved these revisions on 2026-11-28:
    - Use four captures once the target is not 161: Proton, 161 with Nova, the target, and the target with the restore. The gate fails where Nova changed something in 161 and it still differs, and where the restore changed something Nova had not. Differences between 161 with Nova and the target are drift, reported separately as the list on which the reference is silent.
    - Compare standard properties that both builds have, not custom properties.
    - Run the Gate and No-op comparisons in compact density and dark scheme from the first generator milestone, and run No-op for every target's restore.
    - Guard against an instrument that measures nothing: each capture proves the restore loaded through a marker property; Scope on 161 must contain known differences; generator output may not contain `-moz-pref`; and a small committed list of the reference's element keys keeps the capture from shrinking unnoticed.
    - Generate from 161's Nova and Proton structure, never the target's, and take the list of loaded stylesheets from a running 161.
    - Give accepted differences an operating system and version range, and let the public list also hold behaviours the gate cannot measure.
16. **Branches (owner decided 2026-11-28):** `main` receives work only once it is stable. Until then development happens on a pushed branch, where the three-system workflows run.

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

### Observed during setup (Linux, 161.0b2 developer edition)

- The two `omni.ja` archives hold 784 CSS files and 1,154 SVGs. 99 CSS files, 208 SVGs, and 42 JS modules mention the Nova pref, and there are 111 `@nova-cleanup` markers. This matches the independent check above.
- `postcss` parsed all 784 CSS files and wrote all of them back byte-identically. It found 391 `@media` blocks keyed on the pref, holding 2,273 declarations. `lightningcss` failed on all 99 files that mention the pref, and `css-tree` reported recoverable parse errors in 285 files.
- The most common forms are 194 `@media -moz-pref("browser.nova.enabled")` and 80 that also require `pdfjs.enableNova`, against 72 `@media not -moz-pref("browser.nova.enabled")`. The rest are compound forms.
- Python's `zipfile` cannot open `omni.ja` ("Bad magic number for central directory"); `unzip` extracts it with warnings.
- 682 of the CSS files and 1,050 of the SVGs carry an MPL 2.0 header. The remainder have none, and a few mention CC0 or Apache; check each such file's licence before committing it.
- Node 24.20 and 26.8 both run the scaffold's gate.
- The pinned 161.0 release on Linux (build ID 20261118180411) gave the same selected-tab values as the table above: 8px, 4px, 36px with Nova off and 24px, 6px, 32px with Nova on. Two headless launches with measurement took about 3 seconds once the build was cached.
- The Smoke workflow ran the same measurement on hosted `ubuntu-24.04`, `windows-2025`, and `macos-15` runners on 2026-11-28. All three launched the pinned 161.0 build headless, honoured the pref, and returned the same values as Linux above. Each job took under a minute, including the download. On Windows the installer is unpacked with `7z` and Firefox is started with `--wait-for-browser`; on macOS the `.dmg` is mounted with `hdiutil` and Firefox is started with `-foreground`.
- All three 161.0 downloads unpack on Linux: the `.tar.xz` with `tar`, and the Windows installer and the macOS `.dmg` with `7z`. Their `omni.ja` archives sit at `firefox/`, `core/`, and `Firefox.app/Contents/Resources/`, so the files of every system's build can be read on one Linux machine.

### Reported by a second independent check during setup (Linux, 161.0b2; not re-run)

- An SVG served from the profile's `chrome/` folder rendered black as a toolbar icon unless `svg.context-properties.content.enabled` was true. The computed `list-style-image` was identical in both cases, so measurement alone would pass a broken icon restore; the comparator needs a pixel probe for icons. A canvas `drawWindow` probe worked headless in chrome context.
- A full capture of computed styles for every element was 94 MB per configuration (15 MB gzipped), about 874 properties per element, dominated by inherited custom properties. Storing tokens once, plus only the standard properties that differ per element, came to about 1.2 MB. A `tag#id` path identified only 1,589 of 2,253 walked elements uniquely, so the fixture format needs a stable element key.
- A 40-line TypeScript Marionette client over a raw socket ran a full capture in about 14 s. With `marionette.port` set to 0, Firefox writes the chosen port to `$PROFILE/MarionetteActivePort`, so no fixed port is needed. Firefox applies its own automation prefs (updates off and similar) when Marionette is enabled.
- A typed capture function can be sent to Firefox as `fn.toString()` under Node's type stripping, provided it is self-contained.
- `fflate`, `adm-zip`, and `yauzl` all read both `omni.ja` archives. The archive's end-of-central-directory record is valid; the first four bytes of the file are not the directory size.
- All 208 pref-switching SVGs carry the same `<style>` block. Deleting the `@media -moz-pref` block inside it leaves the Proton glyph visible without editing the XML; nine files nest the groups differently.
- Mozilla's Python `marionette_driver` 3.8.0 also drove the build and returned the Nova-off tab values in the table above. Its source encodes platform quirks the harness must copy: on Windows pass `--wait-for-browser` and unpack the installer with `/extractdir=<dir>`; on macOS pass `-foreground` and mount the `.dmg` with `hdiutil attach`. A Python harness on these packages is the fallback if launching from Node fails on Windows or macOS.
- Biome cannot parse `@media -moz-pref(...)`, so it must exclude Firefox CSS, and it skips JSON files over 1 MiB.
- GitHub disables scheduled workflows in a public repository after 60 days without repository activity, so the scheduled Beta and Nightly runs need a keepalive.
- Mozilla's product-details data listed the next release date as 2026-12-04, with Beta at 162.0b3 and Nightly at 163.0a1.

### Reported by a third independent check (Linux, headless idle window; 161.0 release, 162.0b3, 163.0a1)

Not re-run, except the first item.

- **Mozilla can change the pinned build's UI remotely (re-run and confirmed on 161.0).** With Nova off, 161.0 fetches a `nova-pref-removal` notice bar from Remote Settings a few seconds after start. It moved the content area from y=86 to y=192. Setting `MOZ_REMOTE_SETTINGS_DEVTOOLS=1` lets a release build use the dummy settings server that Marionette configures, and the bar no longer appears; `src/firefox/launch.ts` sets it. The 161.0b2 developer edition never showed the bar. Unknown: whether the 161 UI also changes with the calendar date, and whether this variable closes every remote input.
- **The pref** is unlocked on 161.0. On 162.0b3 and 163.0a1 it is locked on and a user value is ignored.
- **Engine changes swamp a direct comparison against 161.** Between 161 and 162.0b3, both with Nova, 1,538 of 2,213 matched elements differ, all because one computed keyword was renamed (`position-visibility: anchors-visible` became `anchor-visible`). 163.0a1 also adds 13 computed properties. Real UI drift is small: 4 elements in 162.0b3 and 13 in 163.0a1 beyond that keyword, plus 29 to 40 added and 37 to 38 removed elements.
- **A capture of 161 with Nova separates the cases.** With a 161-derived token restore applied to 162.0b3, 96 elements were Nova differences the restore had not undone (106 on 161 itself), 1,538 were drift, and 0 were side effects of the restore. 163.0a1 gave the same three numbers.
- **Scope is smaller than first reported.** Counting standard properties only and leaving out inherited custom properties, Nova differs from Proton on 314 elements in the default configuration and 349 in compact density, not 2,215.
- **Element keys.** A key made of the nearest ancestor with a unique id plus a tag and nth-of-type path was unique for all 2,250 elements and matched 98% of them from 161 to 163. A `tag#id` path was unique for only 1,849.
- **Noise is achievable.** 11 of 11 repeat comparisons were empty, including six browsers running at once, with Remote Settings cut off and a wait of at least 1.5 seconds after start. Without the wait, the account button's badge differed.
- **Prototype restores on 161.0**, as elements still differing from Proton, with the No-op count after the slash:

  | Restore | Default | Compact |
  |---|---|---|
  | None (Scope) | 314 | 349 |
  | Computed `:root` tokens (321 rules, 49 unset) | 120 / 0 | 255 / 169 |
  | Static, from every toolkit and browser file | 1,561 / 1,561 | not run |
  | Static, only the sheets the window loads, in load order | 122 / 41 | 122 / 41 |

  Computed token values break Proton's own compact mode; values read from the files keep the density conditions. The 41 No-op failures of the last row are defects of the prototype, of which only an `env(hairline)` one was traced. Dark scheme gave 7 No-op differences for the computed route.
- **Which sheets apply is not in the CSS.** The window loads 87 distinct document stylesheets and 46 more in shadow roots. Copying rules from every file breaks Proton itself; `ai-window-shared.css`, for example, redefines shared tokens on `:root`. The list of loaded sheets has to come from a running 161.
- **How `userChrome.css` behaves:**
  - `:host` rules do nothing there (0 of 147 shadow hosts matched). 63 Nova-on token declarations and 76 Proton-side ones sit on `:host`-only selectors, and 292 more Nova-on token declarations are on elements other than the root.
  - Selectors match inside a shadow tree but never across its boundary, so a rule copied from a component sheet applies in every tree.
  - `!important` declarations in cascade layers are not reversed there as the CSS specification requires and as author sheets do, on 161.0 and 163.0a1 alike. 335 of 650 tokens are declared in more than one layer. Pin this behaviour with a test.
  - `env(hairline)` is empty there and `1.0px` in an author sheet.
  - `@media -moz-pref("browser.nova.enabled")` works there, so a rule wrapped in it is invisible to the No-op comparison.
  - An `!important` token on `:root` beats the inline value that theme code sets, and 21 of the 43 variables themes set are Nova tokens. Installed themes would lose those colours.
- **Mozilla is already removing the pref's code paths.** In 163.0a1, 149 of 161's 2,020 Nova-on declarations are no longer inside a Nova-on block (108 are unconditional) and 56 of the 253 Proton-only declarations are deleted. 162.0b3 shows 45 and 6. Token names are stable so far: 2 of 696 are gone. The static counts in the setup section reproduce exactly on the 161.0 release.
- **The three systems' CSS is nearly the same.** Only 10 (Windows) and 12 (macOS) of 784 CSS files differ from Linux, and one of each mentions the pref.
- **Automation indicator.** Automation adds `#remote-control-box` inside `#urlbar`, and Nova resizes it from 28 to 24 px, so it appears in Scope.
- **Headless against a real window.** A headed run under Xvfb differs from headless (no `customtitlebar`, a generic 16 px font), but the set of Nova-against-Proton differences was nearly the same: one extra element.
- No difference lived only in `::before` or `::after`.

### Reported by third-party coverage (not confirmed against Mozilla sources)

- Firefox 161 went to release on 2026-11-24 and is the last release honouring the pref. The pref is locked in 162 Nightly, and 162 is due 2026-12-08.
- Mozilla's own answer is colour-only "Classic Themes" and Compact Mode, neither of which restores shapes or spacing.
- ESR 153 keeps Proton until about September 2027. It is an alternative for users, not a suitable reference: it differs from current Firefox by every unrelated change since 153, which a measurement diff would misreport as Nova differences.

## Harness recipe that worked (Linux only, 160.0 and 161.0b2)

Launch the Firefox binary under test with a fresh profile and these settings:

```sh
MOZ_HEADLESS=1 MOZ_HEADLESS_WIDTH=1280 MOZ_HEADLESS_HEIGHT=800 \
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 MOZ_REMOTE_SETTINGS_DEVTOOLS=1 \
/path/to/firefox --marionette --no-remote --profile "$PROFILE"
```

`$PROFILE/user.js`:

```js
user_pref("marionette.port", 2931);
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("browser.nova.enabled", false); // true for the Nova-on run
```

The stylesheet under test goes in `$PROFILE/chrome/userChrome.css`.

Without `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`, switching to chrome context fails with "System access is required". `MOZ_REMOTE_SETTINGS_DEVTOOLS=1` keeps Remote Settings from changing the UI (see the third independent check). The recipe as implemented, for all three systems and with a port Firefox chooses, is in `src/firefox/launch.ts`.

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

- **How an agent is woken by a regression (owner decides).** CI can detect a regression and open an issue. The owner agreed on 2026-11-28 that an agent will be woken, and will decide the specifics of the agent loops: what starts the agent, with which credentials, and at whose cost. Build the detection half without waiting for the answer.
- **Guards on unattended merges (agent decides).** Recommended: treat the 161 reference fixtures as immutable once settled (CI fails if a change touches them), and require before/after screenshots in every fix so a passing diff reached by over-fitting rules is visible.
- **Windows and macOS fidelity (agent investigates).** Hosted runners can launch the pinned build headless and measure it on both systems (observed, see above). Still unknown: whether the headless UI there matches what real users see (title bar, window controls, native menus). Compare a headless capture with a capture from a real window once per system.
- **Linux packaging variants (agent decides).** Flatpak and Snap keep profiles in different locations; install instructions need to cover them.
- **Interactive states (agent investigates).** Hover, active, and open-popup states have to be scripted to be measured. How far that can go is unknown.
- **Why the on/off difference grew between 160 and 161 (agent investigates).** Not investigated. What 162 and 163 remove is now measured; see the third independent check.
- **Installed themes (owner decides).** An `!important` token override on `:root` beats the values that theme code sets, so installed themes would lose some colours under the restore. Decide how the generator keeps them before the first release.

Record each decision in the project's docs when it is made.
