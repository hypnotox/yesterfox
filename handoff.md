# Yesterfox handoff

Yesterfox gives people the previous Firefox look on current Firefox without writing CSS themselves. The first target is the pre-redesign "Proton" look on top of the "Nova" redesign that shipped in Firefox 157.

This file is the working brief for the agents that build the project. Once the project has its own docs, move what is still true into them and delete this file.

Written 2026-11-28 and updated through 2026-11-29. Dates and version numbers below are as of those days. Each claim about Firefox is labelled by how it is known; the [Evidence](#evidence) section explains the labels.

## State of the work

Development is on the pushed branch `smoke-test`; `main` holds only the first version of this file (see Settled direction, item 16).

What exists:

- **Pinned reference builds.** `src/firefox/pins.ts` pins Firefox 161.0 for Linux, Windows, and macOS by URL and SHA-256. `src/firefox/install.ts` downloads, verifies, and unpacks the build for the system it runs on.
- **A browser in a known state.** `withBrowser` in `src/firefox/session.ts` starts headless Firefox on a fresh profile in a given state (Nova on or off, density, colour scheme), with every setting that keeps a build's UI fixed, and hands back a Marionette client whose scripts run in the browser UI.
- **Capture.** `src/capture/` records, for every element of the idle main window including shadow trees, its bounding box and its computed standard properties. `src/capture/model.ts` documents the format.
- **Compare.** `src/compare/compare.ts` turns two captures into a flat list of differences, one per element and property.
- **The instrument check.** `npm run verify:reference` (the Reference workflow) passes on hosted Linux, Windows, and macOS runners. `src/verify/instrument.ts` holds its guards.
- **The restore, in two parts.** `npm run verify:restore`, in the same workflow, generates `userChrome.css` from the pinned build and checks it there. `src/generate/` probes the running browser for the stylesheets its window loads (`sheets.ts`) and derives the rules (`tokens.ts`, with `condition.ts` for Nova conditions and `selectors.ts` for what a user stylesheet can express). `src/restore/restore.ts` assembles and writes the `chrome/` folder. `src/verify/restore.ts` judges the result. `properties.ts` derives the second part, the rules for standard properties, with `selectors.ts` for flattening nested rules and for what a selector says about its element. `verify-restore.ts` puts the two parts together. `structure.ts` lists the parts of the window that are left to Nova.

Decisions made while building this, beyond the Settled direction:

- **What a capture records.** Standard properties only, without custom properties and without logical aliases such as `block-size`, whose values the physical properties already carry: 345 properties, 346 on macOS. Each element also records the element it inherits from, and the capture records which properties inherit.
- **Element keys.** The nearest ancestor with an id that is unique in its tree, then a path of tag names and positions among same-tag siblings; `>>` steps into a shadow tree.
- **When a capture is taken.** Once three snapshots in a row, 750 ms apart, are identical. This replaced a fixed wait.
- **Promotion is kept out.** Firefox's built-in onboarding messages are disabled for captures, because they change a fresh profile's UI at times that depend on how fast it started.
- **The unit of a difference** is one element and one name: a property, or one of `box.x`, `box.y`, `box.width`, `box.height`.
- **Recorded lists are exact and complete.** `reference/161.0/<system>/elements.txt` and `properties.txt` list every element key and property of Proton, and the check requires exact equality. This is the full list, not the "small" one of item 15; a complete list also catches a pinned build whose UI changed. The Windows and macOS lists can only be refreshed from the Reference workflow's report artifacts.
- **Sentinels** are in `src/verify/instrument.ts`: one difference each for shape, size inside a shadow tree, geometry, and paint, chosen from the differences Nova makes in all three states on all three systems.
- **Counting.** Reports count an element's own differences: those it does not inherit and that do not merely follow its text colour. Gates compare every difference.
- **Sheets are replayed per tree.** A stylesheet that the document and shadow trees both load is carried over once for each: in the document's copy parts that require `:host` are dropped, and in the shadow copy `:root` parts are dropped and `:host` becomes the tag names of the elements that load the sheet. A sheet that the document loads twice is carried over in both places; one that a shadow tree loads twice counts where it applies last.
- **Order of precedence in the restore.** Cascade layers, lowest first: what cancels Nova's own declarations (`inherit`), shadow trees' rules, the document's rules in Firefox's layers and then outside any layer, and what Firefox itself marked important.
- **The marker is also a canary.** The restore declares its marker in two layers, so it reads as expected only while Firefox lets a later layer win among a user stylesheet's important declarations. If Mozilla changes that, every capture with a restore fails and says "layer-order-reversed".
- **Token values are compared within the reference build.** Captures for the restore check also record every token the restore deals with, asked for by name. With the restore, each must have Proton's value on every element, on Proton and on Nova alike. This is what catches a wrong restore whose effect is not visible in the captured states; comparisons across Firefox versions still use standard properties only.
- **The loaded stylesheet is read back.** The check counts, per token, the declarations Firefox has parsed from `userChrome.css` and requires the numbers written. Firefox drops a rule it cannot read without a word.
- **The generator refuses what it does not model** instead of leaving it out: a token under a condition such as `a or nova`, tokens inside at-rules other than `@media`, `@layer`, `@supports`, and `@container`, and tokens that Firefox marks important in several layers or in both the document and a shadow tree.
- **Known approximations.** A sheet's default namespace is not carried over, so its unprefixed selectors match any namespace. `env(hairline)` becomes `1.0px`, which is too thick on displays with more than one device pixel per CSS pixel.
- **What remains is enforced.** The check fails if the restore changes anything Nova had not, or if one of Nova's differences remains on an element that is not in `NOT_RESTORED` in `src/verify/restore.ts` (the sidebar's box, outline, splitter, header, and one list in its header) or inside a part left to Nova. This is the gate without an accepted-differences file yet.
- **Standard properties: undo and replay.** A rule that holds only with Nova cannot be switched off from a user stylesheet, and no value means "what Firefox's other rules give". So each declaration that depends on the pref is undone with `revert !important`, which falls back past Firefox's own sheets to its built-in ones, and above that every declaration Proton makes of the same group of properties is stated again, important, in Firefox's order. Elements that only Proton has a rule for get the same replay without the undoing.
- **Only the elements concerned.** The replayed rules are nested in one rule per layer and group, `:where(<every selector of a pref-dependent declaration in the group>)`, so they reach no other element; an important declaration of a user stylesheet also beats inline styles and animations, which is the reason to reach as few elements as possible. A Proton rule is left out only if its selector provably cannot name the same element as any of those: another id, another tag name, or another pseudo-element. Stating each rule with its own pruned list instead came to 40 MB.
- **What the restore may reach at all** (`reachable` in `selectors.ts`, for both parts). `revert` and `inherit` undo whatever an element has, whether the generator read it or not. So the document's rules are restricted to the kinds of element, by tag name, that the window held when the sheets were probed, and to elements that are not children of an element whose shadow tree was still empty then. A kind that was absent may be a custom element with rules in a shadow tree of its own. The probe first has panels and menus fill their shadow trees (`ensureInitialized`). On all three systems one kind stays unread, `sidebar-main`.
- **What both designs declare alike is left be.** Firefox imports `urlbar/view-nova.css` and `urlbar/view-proton.css` under opposite conditions, so every declaration in them depends on the pref, although 522 are the same in both. A Nova declaration with a Proton twin (same tree, layer, selector, property, value, and other conditions) is not undone, and the twin counts as a declaration that holds either way.
- **Parts that script builds differently are left to Nova** (`structure.ts`; so far the list of results under the URL bar, `.urlbarView`). Neither part of the restore reaches into them. Because tokens are inherited, and a token is worked out where it is declared, the root of such a part is handed Nova's tokens: for every token the restore bears on and every token that takes its value from one, each declaration Nova makes on an element around the part is stated again for the part, those on the root element first and those on an element in between above them, and tokens that only Proton declares are reset. The check requires that inside such a part every recorded token is what plain Nova has; on Linux every standard property is too. On the reference build with Nova off the part then has Nova's tokens under Proton's rules, so the part is exempt from the comparison with Proton.
- **Groups of properties** are the longhands joined by every shorthand in use and by the physical and logical name of one thing (`padding-left`, `padding-inline-start`). The longhands of each property come from the build (`InspectorUtils.getSubpropertiesForCSSProperty`), the logical pairing from the names.
- **Scope of the property rules.** They are wrapped in `@-moz-document url(<the probed document>)`, since the argument that every competitor is replayed holds only for the document whose sheets were probed. Rules from the document's sheets carry `:where(:root, :root *)`, which matches no element inside a shadow tree; a user stylesheet would otherwise apply them there. The token rules have neither restriction yet.
- **Important declarations of Firefox's** go into layers of their own in the reverse of the normal order, as Firefox orders them: unlayered first, then its layers from last to first, the document's below a shadow tree's. The token part still uses one layer and refuses the cases where that is wrong.
- **What a user stylesheet cannot state leaves its elements alone.** If a Proton declaration cannot be stated, the replay would be missing a competitor, so every element its selector matches is kept out of the undoing and the replay of that group and keeps Nova's rules there, with Proton's tokens. This applies to values with `env()` other than `env(hairline)`, and to values with `var()` that contain a reserved colour keyword or take a token that may hold one (see the evidence below). `derivation.json` lists them. The same goes for the children of a shadow host whose sheets have a `::slotted()` rule for the group, and for a host with a `:host-context()` rule. It is why the sidebar's box, outline, and splitter still differ.
- **Refused or reported, as in the token part:** a pref-dependent declaration inside an at-rule other than `@media`, `@supports`, `@container`, `@starting-style`, and `@layer`; nested layers; a pref-dependent Proton declaration that cannot be stated. Rules for the inside of a shadow tree and `::part()` rules are reported as not carried over.
- **The read-back counts every property.** For each longhand, the number of blocks of declarations that declare it must be the same in the written stylesheet and in what Firefox parsed. This caught a selector Firefox rejected on Windows only.
- **The page shadow is a fourth known difference** the restore must put back. It is a rule of Nova's own, so only the property part undoes it.

Next:

1. The sidebar. Its box, outline, splitter, and header keep Nova's look on all three systems because their Proton rules take tokens that may hold a reserved colour; see Open questions.
2. From the structure review of the property part, before a third part is added: one shared reading of the sheets for both parts (the token part refuses `@starting-style` and `a or nova`, which the property part carries; it also keeps one layer for important declarations), a `deriveRestore` that owns what the restore consists of and lets a part carry files into the marker, and the probe split into the sheets and the facts about the build's CSS engine.
3. More states in the check. Scripts for about 30 states exist from the review; the URL bar's results open and split view with a notification bar would have caught two of its findings.
4. Icons.
5. A target other than 161, which needs the element-key question under Open questions answered first.
6. The accepted-differences file, the published restore, and the site.

## The reference

This project defines "Proton" as Firefox 161 with `browser.nova.enabled = false`. Firefox 161 is the last release that honours that pref, so it is the newest build in which the old and new designs can be compared with nothing else changed. The pref switches designs on the 161.0 release on all three systems (observed).

`https://archive.mozilla.org/pub/firefox/releases/161.0/` served builds for all three systems on 2026-11-28 (observed): `linux-x86_64/en-US/firefox-161.0.tar.xz`, `win64/en-US/Firefox Setup 161.0.exe` and `.msi`, and `mac/en-US/Firefox 161.0.dmg` and `.pkg`, with `SHA256SUMS` at the release root. The `.tar.xz`, `.exe`, and `.dmg` downloads matched their published hashes. No 161.0.1 existed that day. The same archive still served 160.0 and 153.0esr.

Still to be taken from the pinned build:

- **Icons:** the Proton glyphs. Many SVGs hold both designs in one file (for example `<g class="proton">` and `<g class="nova">` switched by an in-file `@media -moz-pref(...)`), so extract the Proton variant into standalone files.
- **CSS:** the Proton values. Some sit in blocks under `@media not -moz-pref("browser.nova.enabled")` and in Proton-only files such as `urlbar/view-proton.css`, inside the build's `omni.ja` archives. Those blocks are the smaller part: most Nova styling sits in `@media -moz-pref("browser.nova.enabled")` blocks that override unconditional base rules, so the Proton value of a property is often the base rule, not a rule in a `not` block (see [Observed during setup](#observed-during-setup-linux-1610b2-developer-edition)).

The reference eventually needs more than the idle window: hover and active states, open menus, panels, context menus, the customise view, and vertical tabs.

Files copied or adapted from Firefox's CSS and SVGs are MPL-2.0. Commit them with an MPL-2.0 `LICENSE` file and their original licence headers intact; the repository is public, so committing them is publishing them.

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
17. **Where generation runs (owner decided 2026-11-29):** on each system's own hosted runner, in the job that verifies that build. A developer machine therefore produces the Linux restore only.
18. **Generator design (owner decided 2026-11-29):**
    - The stylesheets come from a probe of the running pinned 161, not from the `omni.ja` archives.
    - The derivation is "replay": for every token under a Nova condition of either polarity, re-emit Proton's own declarations as written, in order and with their other conditions, marked to win over Nova's. The corrections from the design review under [Evidence](#evidence) are part of this.
    - This milestone enforces four things: applying the restore to Proton changes nothing, the restore demonstrably loaded, the known Nova differences that tokens restore are gone, and the output has no rule conditional on `browser.nova.enabled`. Rules conditional on other prefs, such as vertical tabs, stay as Firefox wrote them. What still differs from Proton is reported as a number until rules for other properties exist.
19. **Installation stays manual, not an extension (owner decided 2026-11-29; checked in the 161.0 release build):** users install the `chrome/` folder by hand. An ordinary theme can set 42 colours, three images, and six layout-free properties, and nothing about shape, spacing, or icons. Loading CSS into the browser UI from an extension needs a theme experiment, and `AddonSettings.sys.mjs` makes experiments unavailable in official releases ("Official releases ignore this preference"); they work only on Nightly, Developer Edition, and unbranded builds. A script loader installed into Firefox's program folder could reach behaviour that CSS cannot, at the cost of admin rights and of running privileged code. Neither that nor a theme experiment for Nightly and Developer Edition is planned.

## State what cannot be restored

Known so far: the list of results under the URL bar keeps Nova's look entirely (see `src/generate/structure.ts`), the tab-group editor keeps Nova's order of elements, and the sidebar keeps Nova's rules for its box, outline, and splitter.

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
- A smoke test, since replaced by the reference check, ran the same measurement on hosted `ubuntu-24.04`, `windows-2025`, and `macos-15` runners on 2026-11-28. All three launched the pinned 161.0 build headless, honoured the pref, and returned the same values as Linux above. Each job took under a minute, including the download. On Windows the installer is unpacked with `7z` and Firefox is started with `--wait-for-browser`; on macOS the `.dmg` is mounted with `hdiutil` and Firefox is started with `-foreground`.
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

### Observed on hosted runners (161.0 release; Linux, Windows, macOS; 2026-11-29)

- **The instrument is repeatable on all three systems.** Two captures of Proton were identical in default, compact, and dark states. A settled window also stayed identical for a further 75 seconds, in both designs, on all three.
- **Before onboarding messages were disabled,** two captures of Proton differed on Windows in one element: a built-in message badges the account button about a second after a fresh profile starts, and slower launches caught it mid-change. The same badge appeared at 1.5 seconds on Linux.
- **How much Nova changes,** as elements with differences of their own, with all differing elements in brackets:

  | System | Elements | Default | Compact | Dark |
  |---|---|---|---|---|
  | Linux | 2,250 | 283 (314) | 318 (349) | 279 (287) |
  | Windows | 2,249 | 362 (1,559) | 394 (1,559) | 354 (1,559) |
  | macOS | 2,310 | 378 (1,620) | 384 (1,620) | 370 (1,620) |

- **Nova changes inherited colours on Windows and macOS but not on Linux.** There the accent colour (`oklch(0.55 0.24 260)` to `rgb(118, 78, 221)`) and the text colour differ on the root, which every element below inherits. On Linux the root's accent and text colour are the same in both designs. Work done on Linux alone will therefore not surface the colour restore.
- **The Linux runner and a developer machine agree.** The hosted Ubuntu runner produced the same element and property lists and the same counts as a CachyOS desktop.
- **A job takes one to two minutes** for nine captures, including the download when the build is not cached.

### Observed with the token restore (161.0 release; Linux, Windows, macOS runners; 2026-11-29)

Elements with differences of their own, Nova against Proton, before and after the restore:

| System | Default | Compact | Dark |
|---|---|---|---|
| Linux | 283 to 72 | 318 to 68 | 279 to 71 |
| Windows | 362 to 71 | 394 to 67 | 354 to 73 |
| macOS | 378 to 71 | 384 to 67 | 370 to 73 |

- The restore changed nothing on Proton itself, in any state on any system, and put back the three sentinel differences.
- On Linux it deals with 505 tokens: 442 have a Proton declaration stated again and 63 exist only under Nova and are cancelled. The first version of the stylesheet was about 176 KB.
- Two rules with a declaration that depends on the pref could not be carried over: `#PopupSearchAutoComplete::part(content)` in `urlbar/view-nova.css` and in `urlbar/view-proton.css`.
- `env(hairline)` was replaced in two values.
- What the restore changed although Nova had not was 1 or 2 elements in default and dark and 8 or 9 in compact, all box positions and sizes that follow from differences still remaining. In default it is the automation indicator in the URL bar, moved by one pixel.
- Shadow trees load shared sheets in different relative positions (`moz-button` loads its own sheet before a shared constructed sheet, `moz-checkbox` loads another first), so their lists are merged into one order that agrees with each.

### Observed with the property restore (161.0 release; Linux, Windows, macOS runners; 2026-11-29)

Elements with differences of their own against Proton, with Nova, after the token part alone and after both parts:

| System | Default | Compact | Dark |
|---|---|---|---|
| Linux | 72 to 4 | 68 to 4 | 71 to 3 |
| Windows | 71 to 3 | 67 to 3 | 73 to 5 |
| macOS | 71 to 3 | 67 to 3 | 73 to 5 |

- What remains is the same on all three systems: `#sidebar-box`, `#sidebar`, `#sidebar-splitter`, and in some states `#sidebar-header` and a `panel-list` in the sidebar's header. All are left alone because of reserved colours. Nothing else in the idle window differs, the restore changes nothing on Proton, and no box is moved any more.
- On Linux the loaded sheets hold 1,134 declarations of standard properties that apply only with Nova and 860 that apply only with Proton, against 8,040 that apply either way. 632 and 661 of them are `urlbar/view-nova.css` and `urlbar/view-proton.css`, which Firefox imports under the pref.
- The stylesheet is about 2.0 MB: 707 undoing declarations, about 8,000 replayed ones counted once for each selector, and about 1,870 handed back to the URL bar's results. Nearly all of Proton's declarations in the affected groups are replayed, because a selector that ends in a class cannot be shown to differ from another.
- Cost, measured on one Linux machine, headless, before and after the review fixes alike: a restyle of the whole window takes about 20 to 28 ms instead of 3 to 5 ms, and the session is restored about 0.2 to 0.45 s later. A restyle of one tab is unchanged. The token part alone costs nothing measurable. `@scope` in place of nesting was about twice as slow.
- **How user stylesheets behave in this build** (each tested):
  - `revert !important` gives the value of Firefox's built-in sheets, past its author sheets, and a later layer overrides it.
  - `:where(:root, :root *)` matches no element inside a shadow tree; an unrestricted selector does. `:host` does not match from a user stylesheet.
  - A rule nested in a pseudo-element's rule (`a::before { &:hover {} }`) matches nothing, as the specification says. Firefox's Windows `browser.css` has one.
  - `@property` and style queries (`@container style(--token: value)`) work, the former also inside `@media`.
- **Reserved colour keywords.** Seven tokens are set to colours that only Firefox's own sheets may use: `--toolbox-background-color`, `--toolbox-text-color`, their two inactive forms, and `--sidebar-background-color`, `--sidebar-border-color`, `--sidebar-text-color`, set to `-moz-headerbar`, `-moz-sidebar`, and the like. A user stylesheet may write such a keyword out, but a declaration of its own that uses `var()` is parsed again without that right, so it is invalid when the keyword is written beside the `var()` or arrives through it, and the property silently falls back to its initial or inherited value. On Linux these tokens hold the keywords by default, since `(-moz-native-theme)` is true there; elsewhere they do in forced colours, and the sidebar ones with a theme that sets no sidebar colours. `env(hairline)` and the `env(-moz-gtk-csd-…)` names do not work in a user stylesheet at all. In the token values of the loaded sheets, colours were the only reserved keywords found, tested against about 50 properties.
- **Registering those tokens was tried and set aside.** `@property` with `<color>` from the user stylesheet makes Firefox compute its own declaration of such a token to the colour, which every rule can then use. But the token is then computed on the root element, so `light-dark()` and system colours no longer follow the colour scheme of the element that uses them, which themes set differently for the toolbar and the sidebar; the token part's own declarations of a registered token cannot name the keyword; and a registered property cannot take the keyword as its initial value. A style query cannot stand in either: it compares a token with one exact value, and misses a keyword inside `color-mix()`.

### Reported by a review of the property restore (Linux, 161.0 release; fixed where noted; 2026-11-29)

The reviewer compared Proton, Nova, and both with the restore in about 30 states the capture does not show, and mutated the generator 21 ways.

- **`revert` undid rules that were never read.** In split view, a notification bar is a `notification-message`, whose shadow tree loads `infobar.css` and `moz-message-bar.css`. No bar exists in the idle window, so neither sheet was probed, and undoing Nova's rule for the bar removed its margin and borders on Proton itself. The token part did the same to `--info-bar-background-color` with `inherit`, which made the bar transparent. Fixed for both parts by reaching only kinds of element that were present when probed.
- **An inline style was overridden.** With the URL bar's results open, Firefox hides `.search-one-offs` with an inline `display: none`. Replaying `display: flex` for it showed it, and the list grew by 49px on Proton. The rule was only replayed because both `view-*.css` sheets state it. Fixed by leaving alike declarations be. The limit itself stands: an inline style or animation on an element the restore reaches loses to it.
- **Proton's rules do not fit what Nova's script builds.** With the results open on Nova, the restore broke every row into three lines and the list filled the window (seen in a screenshot, not in the review's numbers, where differing element keys hid it). Fixed by leaving `.urlbarView` to Nova. The tab-group editor is the milder case: it gets Proton's rules on Nova's order of elements, the colour swatches above the name field, which is not broken.
- **The check passed for ten wrong generators.** Without the undoing layer the count of differing elements rose from 4 to 26, which was reported and not enforced; that is fixed. Nine more gave the same counts as the right generator: the colour group's replay dropped, either order of layers reversed, important layers below normal ones, no restriction to the document, no `@-moz-document`, and the replay of Firefox's important declarations, of shadow hosts, or of pseudo-elements dropped. The idle window exercises none of these; only unit tests cover them.
- `html|*` was read as the tag name `html`, and `.foo&` inside `tab {}` became `.footab`. Both fixed. Neither form occurred where it mattered in the Linux sheets.
- A value such as `border-area` is also reserved to Firefox's sheets beside `var()`, but occurs only in Nova's rules. Only colours are tested for.
- **States that were clean** for the property part after the fixes, as changes to Proton, side effects, and values that are neither design's: app menu, sidebar open, pinned and grouped tabs, hover locks, customize mode. With the results open, the only such values are positions and sizes around the list. With vertical tabs they are inside `sidebar-main`, which was not probed.
- **The token part changes Proton under the Alpenglow theme** (about 190 own differences; the token part alone reproduces it). This is the open question on installed themes, now measured.

### Reported by a review of the generator's first version (Linux, 161.0 release; fixed where noted)

- **A rule with a namespace prefix was dropped by Firefox** because the stylesheet did not declare the prefix: `xul|findbar` in `findbar.css`, so the find bar kept Nova's height (45px against Proton's 43px). No check saw it, since the find bar is not in the idle window. Fixed: the restore declares the prefixes, and the loaded stylesheet is read back. About 26 rules in the loaded sheets use `html|` or `xul|` prefixes.
- **The first checks passed for wrong restores.** Mutated generators without the cancel layer (62 tokens wrong), with `:root` kept in shadow-only sheets (21 tokens changed on Proton's root), or naming only the first kind of host (9 tokens wrong) all passed. Fixed by comparing token values.
- **Listing custom properties through the computed style is lossy in this build:** on `#tabContextMenu` it gave 7 names twice and left out names that `getPropertyValue` returns. Earlier token counts in this file that came from such listings may be off.
- **689 of the 2,250 captured elements have no computed style** in any capture: the content of closed menus and panels. The comparisons say nothing about them until those are opened.
- **Vertical tabs are outside the probe.** With `sidebar.revamp` and `sidebar.verticalTabs` on, `sidebar-main`, `sidebar-pins-promo`, and `moz-card` load four sheets the idle probe lacks, three of which mention the Nova pref; 7 `--badge-*` tokens on `sidebar-main` then keep Nova's values. `sidebar-main` also loads one sheet twice, which the first version could not lay out (fixed).
- With the find bar and the URL-bar view open, token values otherwise equalled Proton's; the same held under `(prefers-contrast)`.
- The probe is the same immediately and six seconds later, and no user-agent sheet names the pref or declares a token.

### Reported by two reviews of the capture code (Linux; not re-run)

- Firefox ignores a script timeout passed with a script. Only the session's timeout counts, 30 seconds unless set with `WebDriver:SetTimeouts`; the client now sets it.
- Each launch wrote to the user's own `Crash Reports` directory until `MOZ_CRASHREPORTER_DISABLE=1` was set. A browser kept open for more than about a minute also sent one crash ping to `incoming.telemetry.mozilla.org`, which that variable did not stop; captures finish well inside a minute. The cause was not traced.
- No request left the browser during a normal capture, and the dummy settings server gives the same window as the bundled settings data.
- On Linux in the default state, 7 `::before` or `::after` boxes differ between the designs and 1 exists only under Nova. All belong to elements that also differ, but once a restore fixes such an element nothing reports whether its pseudo-element was fixed.
- The id-less `key` children of `#mainKeyset` sit at different positions on Linux and Windows, so one key names different elements on the two systems. That is harmless across systems, which are never compared, and shows what an inserted element will do across versions.

### Observed while designing the generator (Linux, 161.0 release, idle window; 2026-11-29)

- A script run in the browser returns every stylesheet the window loads, and `fetch` on each `chrome://` URL returns its source text. That is 317 sheet entries: 93 in the document (87 distinct URLs) and 224 in shadow roots (46 distinct URLs, 20 kinds of host element). 206 arrive through `@import`, and 26 are constructed sheets without a URL. The 103 distinct texts total about 1 MB and all parse with `postcss`. The list is the same with Nova on and off.
- In those sheets, Nova-on blocks hold 630 token declarations (401 distinct tokens) and 406 plain-property declarations; Nova-off blocks hold 65 and 89. 352 of the 401 tokens are also declared outside Nova blocks; 49 exist only under Nova.
- Only 14 of the 630 Nova token declarations are on `:root` alone. 524 are on selectors containing `:host`, mostly in the design-system token sheets that the document and components each load, and 524 sit inside `@layer`.

### Reported by a design review of the generator (Linux, 161.0 release, idle window; not re-run)

The proposed derivation is "replay": for every token Nova touches, re-emit Proton's own declarations as written, in order, with their conditions, marked `!important`. A scratch prototype gave these results, as elements with differences of their own, against a scope of 283 / 318 / 279:

| Prototype | No-op: elements | Remaining: default / compact / dark |
|---|---|---|
| Replay as first proposed | 4 | 219 / 199 / not read |
| Plus tokens declared only in Nova-off blocks | 4 | 82 / 82 / 82 |
| Plus a layer for author `!important`, and `:root` dropped for shadow-only sheets | 0 | 78 / 78 / 78 |
| Plus Nova's own declarations cancelled | 0 | 73 / 73 / 72 |

What the corrections are, and other facts the generator has to respect:

- **Select tokens by either polarity.** 55 tokens have their Proton value only in a `not -moz-pref` block over a base that already holds Nova's value, among them `--tab-min-height`, `--link-color`, and `--focus-outline-color`. Selecting only tokens that a Nova-on block declares leaves the tab at 32px, and can be worse than no restore: `--urlbarview-margin-inline` computes to empty when the token it refers to is declared only in `view-proton.css`.
- **Do not flatten author `!important`.** Three replayed declarations were already important; `popup.css` sets `--panel-border-radius: 0px !important`, which then loses to `#PopupAutoComplete`. A generator-owned `@layer` order with a last layer for originally important declarations fixed it.
- **Layers.** In `userChrome.css`, later layers and unlayered rules win among `!important` declarations; an author sheet reverses them as the specification requires (tested). Replay relies on this. Mozilla may fix it, which would invert every winner, so pin it with a two-rule guard run on each target build.
- **A selector means different things in different trees.** The unit of replay is a sheet in a tree, not a sheet.
  - `:root, :host` in sheets that only shadow trees load matches nothing as `:root` in the browser but is live in `userChrome.css`; 19 tokens leaked onto the root. Drop `:root` there and translate `:host` to the host's tag name, which reproduced Proton's values.
  - 403 of the Nova-on declarations "on `:host`" are on `:root, :host(.anonymous-content-host)`, which matches no host in this window; they are in effect `:root` rules.
  - `::part()` does not match from `userChrome.css`; `[part~=…]` does.
  - Rules on inner selectors of shadow-only sheets would apply in every tree. Skip and list them.
- **Nova conditions are not two-valued.** The loaded sheets hold 8 compound forms, such as `(not nova) and (-moz-platform: macos) and (prefers-contrast)` and `sidebar.verticalTabs or nova`, plus two conditional imports. One function should reduce a condition to always, never, or a remaining condition, and fail on a form it does not know.
- **Other prefs.** 14 replayed declarations sit in media on four other prefs (`sidebar.verticalTabs`, `sidebar.revamp`, `browser.urlbar.richSuggestions.featureGate`, `widget.macos.native-popovers`). Unwrapping them would force horizontal-tab values on vertical-tab users.
- **Token values compared within one build** located every defect above; the standard-property No-op missed the root leak.
- **Cancelling Nova's own declarations** with `inherit !important` in a lowest layer took differing token values from 78,513 to 0.
- **Other chrome documents.** In the Library window No-op is empty and Nova's 19 differing elements are restored, but 123 main-window tokens leak in. `@-moz-document url(chrome://browser/content/browser.xhtml)` works in `userChrome.css` if scoping is wanted.
- **The probe matches the archives.** All 103 probed texts are byte-identical to archive files; opening the app menu, the sidebar with horizontal tabs, and the URL-bar view added no sheet URL; none of the 26 constructed sheets declares a token or names the pref. The probe covers 33 of the 99 CSS files that mention the pref; the rest belong to content pages, the sidebar's own document, the AI window, and similar.
- **`env(hairline)`.** One replayed declaration uses it. Proton's value is `0.5px` at 2x.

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

Without `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`, switching to chrome context fails with "System access is required". `MOZ_REMOTE_SETTINGS_DEVTOOLS=1` keeps Remote Settings from changing the UI (see the third independent check). The recipe as implemented, for all three systems and with a port Firefox chooses, is in `src/firefox/launch.ts` and `src/firefox/session.ts`.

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
- **Guards on unattended merges (agent decides; partly built).** The instrument check and its recorded lists exist. Still to do: make CI fail when a change touches the recorded lists or the sentinels without saying so, require before/after screenshots in every fix so that over-fitted rules are visible, and have the owner require the checks on `main` through branch protection. Until then a failing Reference run blocks nothing.
- **Element keys across versions (agent investigates).** Keys count position among same-tag siblings, so an element inserted in a newer version shifts its neighbours and one key can then pair two different elements. Measure how often this happens from 161 to 162 and 163, and decide between less shift-prone positions and an identity hint per element, before a target other than 161 is compared and before keys are written into an accepted-differences file.
- **Pseudo-elements (agent decides).** Captures do not record `::before` and `::after`. Decide at the gate whether they must.
- **Moving targets (agent investigates).** Release, Beta, and Nightly builds have no fixed hash to pin, so they need a resolver that produces a pin at run time; record the build ID in every report. The macOS bundle name of Nightly may differ from `Firefox.app`.
- **Windows and macOS fidelity (agent investigates).** Hosted runners can launch the pinned build headless and measure it on both systems (observed, see above). Still unknown: whether the headless UI there matches what real users see (title bar, window controls, native menus). Compare a headless capture with a capture from a real window once per system.
- **Linux packaging variants (agent decides).** Flatpak and Snap keep profiles in different locations; install instructions need to cover them.
- **Interactive states (agent investigates).** Hover, active, and open-popup states have to be scripted to be measured. How far that can go is unknown. The property part is derived for all states but checked only in the idle window; in other states an inline style or an animation on an element the restore reaches would lose to it.
- **Why the on/off difference grew between 160 and 161 (agent investigates).** Not investigated. What 162 and 163 remove is now measured; see the third independent check.
- **The sidebar and reserved colours (agent investigates).** The property part leaves alone every element whose Proton rule takes a token that may hold a reserved colour, 44 to 52 declarations by system, which keeps the sidebar at Nova's look. Two ways to get it back, neither built: state such a rule with the keyword written out under a style query for the exact keyword, where the token is the rule's only `var()` and all the token's values are a bare keyword or free of one; or register the tokens only under `(-moz-native-theme) or (forced-colors)` and leave them to Firefox there, which needs themes among the measured states first.
- **Cost of the property part (agent investigates).** About 8,000 replayed declarations for about 700 of Nova's, and a 2 MB stylesheet. Candidates: dropping selectors from the list that another one covers, stating rules with an id or tag name with a short list of their own, and showing more selectors to be about different elements.
- **Installed themes (owner decides).** An `!important` token override on `:root` beats the values that theme code sets, so installed themes would lose some colours under the restore. Decide how the generator keeps them before the first release. Measured since: with the built-in Alpenglow theme the token part changes about 190 values on Proton itself.

Record each decision in the project's docs when it is made.
