---
type: Project Topic
title: Firefox builds
description: How the pinned Firefox builds are fetched, started headless in a fixed state, and driven over Marionette, and what keeps their UI from changing between runs; read before changing pins, launching, or anything that starts a browser.
paths:
  - 'src/firefox/**'
  - 'src/marionette/**'
  - 'tests/marionette/**'
---

# Firefox builds

Every measurement is taken from a hash-pinned Firefox, never a system Firefox, and every browser is started through `withBrowser` in `src/firefox/session.ts`. That function holds every setting that keeps a build's UI fixed, so that whatever looks at a running browser looks at the same one. Add a setting there, not at a call site.

## Pins and installation

`src/firefox/pins.ts` pins the reference build and each target for Linux, Windows, and macOS by URL and SHA-256, from Mozilla's archive, `https://archive.mozilla.org/pub/firefox/`:

- `REFERENCE_BUILD`, Firefox 161.0, the last release that honours `browser.nova.enabled`. It is Proton: started with the pref off, it gives the declarations the restore states again and the captures the restore is judged against.
- `TARGETS`, every build a restore is made for, the release first ([later targets](../decisions/later-targets.md)). Each target names its channel (release, beta, or Nightly), its build as Mozilla's archive names it, such as `163.0b3`, and the version Firefox reports, which names its restore and its accepted differences and which no two targets share: a beta reports `163.0`, a Nightly `164.0a1` for every build of its cycle. `targetOf` finds a target by that version. `TARGET_BUILD` is the release target's pins, which the instrument check measures. The targets are Firefox 162.0, the first, and Beta 163.0b3, which stands for Developer Edition 163 ([later targets](../decisions/later-targets.md)); its hashes are from the beta's `SHA256SUMS` under `pub/firefox/releases/163.0b3/`, and its Windows and macOS files are named `Firefox Setup 163.0b3.exe` and `Firefox 163.0b3.dmg`. 162.0 locks `browser.nova.enabled` on: started with the pref set to false, it still reports it true (tested on Linux, 2026-12-09). So it is only ever started with Nova on. The restore for it is generated from both builds: the generator probes the reference build with Proton showing and the target with Nova on, and refuses a browser that does not report the version and design it asked for ([restore generation](restore-generation.md)).

The hashes are from each release's `SHA256SUMS` and were confirmed against the downloads of all three systems. `src/firefox/install.ts` downloads the build for the system it runs on into its own folder under `.cache/`, `firefox-<version>-<system>`, verifies the hash, and unpacks it: `tar` on Linux, `7z` for the Windows installer, and `hdiutil` for the macOS `.dmg`. It writes `installed.sha256` into the folder only once the build is unpacked, and takes a folder with that marker as it is. The 162.0 downloads hold the binary where the install looks for it, as 161.0's do (Linux unpacked and run; the Windows installer and the `.dmg` listed with `7z`). On macOS the install copies the one app bundle of the `.dmg` to `Firefox.app`, whatever its name, since Nightly's is `Firefox Nightly.app`.

All three downloads also unpack on Linux, the Windows installer and the `.dmg` with `7z`, with their `omni.ja` archives at `firefox/`, `core/`, and `Firefox.app/Contents/Resources/`. So the files of every system's build can be read on one Linux machine, although only its own build can be run there.

## Starting a browser

`src/firefox/launch.ts` starts Firefox headless at 1280 by 800 on a fresh profile, a new folder in Node's `os.tmpdir()` (`TEMP` on Windows; the Reference workflow points it at the runner's own temporary folder, [automation](automation.md)), with `--marionette --no-remote --profile`, plus `--wait-for-browser` on Windows and `-foreground` on macOS. `marionette.port` is 0, and Firefox writes the port it chose to `MarionetteActivePort` in the profile. `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` is required: without it, switching to the browser UI context fails with "System access is required". A restore is installed by copying its folder to the profile's `chrome/`.

`withBrowser` takes the state to measure: Nova on or off, density, colour scheme, optionally a restore, optionally an installed theme, and optionally a scene. A theme (`THEMES` in `src/firefox/themes.ts`) is enabled through Firefox's add-on manager once the session has started and before the scene opens, and `withBrowser` waits until the root element's `theme-effective-id` names it, for at most `THEME_TIMEOUT_MS`, half the session's script timeout; with four browsers at once on Linux, Alpenglow showed 25 to 181 ms after the session started (tested 2026-12-09). What it fixes, and why:

- **`MOZ_REMOTE_SETTINGS_DEVTOOLS=1`.** Mozilla can change a pinned build's UI remotely. With Nova off, 161.0 fetches a `nova-pref-removal` notice bar from Remote Settings a few seconds after start, which moved the content area from y=86 to y=192 (confirmed). The variable lets a release build use the dummy settings server that Marionette configures, and the bar no longer appears. The dummy server gives the same window as the bundled settings data (reported). Unknown: whether the 161 UI also changes with the calendar date, and whether this variable closes every remote input.
- **Onboarding messages are disabled.** Firefox's built-in promotion changes a fresh profile's UI at times that depend on how fast it started: a badge on the account button about a second in, which made two captures of Proton differ on Windows.
- **`MOZ_CRASHREPORTER_DISABLE=1`.** Each launch otherwise writes to the user's own crash report directory.
- **`toolkit.legacyUserProfileCustomizations.stylesheets`** is on, as users must set it for Firefox to load `userChrome.css`.
- **`extensions.webextensions.uuids`** gives a theme the same internal id in every profile. Firefox otherwise picks one at random, and it stands in the `moz-extension://` URLs of the theme's images, such as Alpenglow's background, which then differed between two browsers (tested on 161.0 for Linux).

`withBrowser` also records what became of each browser it starts, for finding out why browsers stop answering: its binary, whose path names its build, the state asked for, its process id, when Marionette was listening, sent its greeting, and answered the first command, when the theme asked for showed, when what was done with the browser ended, when the browser ended and whether it did so by itself once asked to quit, why it failed, and the end of its output. The process id is recorded as soon as the process has started, also for a browser whose Marionette never listened. Both checks write these records to `browsers.json` in their report folder when they exit, also on a failure or an interrupt.

Once all of its browsers have ended, `allEnded` checks that no process of the build they ran is still running, and fails the run naming each such process's id, parent id, and command line; a browser started alone is checked with the next batch. A process that is gone within 5 seconds counts as ending, not left over. The check finds a process by the folder its program lies in, the build's folder, because whatever a browser starts runs from there, while its parent may have ended: on Windows the launcher ends with the browser, whose content processes keep its id as their parent; on Linux and macOS a process whose parent has ended is handed to another parent. The processes are listed with `ps` on Linux and macOS, and with `Get-CimInstance Win32_Process` through PowerShell on Windows. Each browser that did not end by itself once asked to quit is killed before the check, so the check finds what outlives that: a process the kill did not end, or one that its browser's end left behind. It also fails while a browser started by the same run is still running, which neither check ever has, and it would count the processes of another run of the same build on the same machine at the same time, so run the two checks one after the other. On Linux, a killed browser took every process it had started with it within a second (tested 2026-12-09). A browser left running and a browser of the build whose parent had ended each made the check fail with their process ids (tested on Linux).

No request left the browser during a normal capture (reported). A browser kept open for more than about a minute sent one crash ping to `incoming.telemetry.mozilla.org`, which the crash reporter variable did not stop (reported); the cause was not traced, and captures finish well inside a minute.

## Scenes

A scene is what the window shows beyond the idle window: something opened by script before anyone looks. `src/firefox/scenes.ts` defines them and lists, in `SCENES`, those that the generator reads stylesheets in and every check measures: the idle window, the URL bar's results open (`urlbarResults`), split view with a notification bar (`splitViewNotification`), and the sidebar open (`sidebarOpen`).

A scene has the prefs it needs, set before the browser starts, and an `open` function that `withBrowser` runs in the browser before handing over the client. Checks start several browsers at once and wait for them with `allEnded`, so that a failure in one does not end the process while the others are open; the launcher also kills whatever is still running when the process exits. When adding a scene:

- `open` is sent as source, so it must be self-contained and an arrow function or function expression; a method written as `async open() {}` does not parse on the other side.
- `open` must wait until the scene is there and throw if it does not come: a scene that silently stays idle measures nothing new. It must also wait for what still changes while the scene opens, since each snapshot taken meanwhile is wasted and takes seconds on a slow machine. Split view is handed over once nothing moves and its button in the URL bar has its icon, which Firefox gives it in a task that waits for the window to be idle (`tabsplitview.mjs`); snapshots taken one after another can hold that task up.
- Keep it from depending on the network or on timing. Every result of the URL-bar scene comes from the fresh profile: Marionette's own automation prefs already keep search suggestions off, and the scene's pref only says so. Split view is on by default in 161.0, so that scene's pref changes nothing either.
- A scene must come out the same each time; the instrument check captures every scene twice ([measurement](measurement.md)). Where the scene's elements can come about in more than one way, give it an `openOtherwise` that takes another way, and the second of those captures uses it: the URL-bar scene searches twice there, because the list numbers its rows by how often it has updated them.
- Give it a known difference that only shows while it is open, in `RESTORED_IN` ([restore check](restore-check.md)); `open` runs once, and nothing else would notice a scene that closed again before the capture.
- A scene also widens what the generator reads and reaches ([restore generation](restore-generation.md)), so adding one can change the restore itself.

## Marionette

`src/marionette/` is a small client over a raw socket. Messages are `<byte length>:<json>`; a request is `[0, id, name, params]` and a response `[1, id, error, result]`. Scripts run in the browser window itself, so `document`, `getComputedStyle`, `Services`, and `InspectorUtils` are available.

- A function is sent as its source text, so it must be self-contained ([stack](../decisions/stack.md)).
- Firefox ignores a script timeout passed with a script. Only the session's timeout counts, 30 seconds unless set (reported); the client sets it to `SCRIPT_TIMEOUT_MS` when the session starts.
- Firefox applies its own automation prefs (updates off and similar) when Marionette is enabled. Automation also adds `#remote-control-box` inside `#urlbar` and paints the URL bar with a striped indicator, so URL-bar screenshots show it ([measurement](measurement.md)).

## Not built

A beta or Nightly is pinned like a release, one build each, and moved forward by a pull request, not resolved at run time (the owner, 2026-12-12; [later targets](../decisions/later-targets.md)). Nothing finds a newer build yet; see the [roadmap](../roadmap.md).
