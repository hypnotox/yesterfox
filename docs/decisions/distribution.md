---
type: Architecture Decision
title: Output and distribution
description: The restore ships as a chrome folder that users install by hand, offered per Firefox version on a static GitHub Pages site together with the list of what cannot be restored, and visitors can choose its parts, which their browser assembles from checked files; read before building the site, the release, or the install instructions.
decision_status: accepted
status: draft
---

# Decision: output and distribution

Agreed with the owner on 2026-11-28 (hosting and manual installation decided on 2026-11-28 and 2026-11-29; first users, releases, and themes on 2026-11-30; the first target on 2026-12-09; selectable parts on 2026-12-10). In effect since the first release, v0.1.0 (2026-12-10), for the 162.0 release: the agent created the tag after telling the owner, as confirmed below, and the site at https://hypnotox.github.io/yesterfox/ and the GitHub release offer a zip per system ([roadmap](../roadmap.md)). The site offers only the versions a run's restore check judged the restore on. Downloads for other Firefox versions, such as the beta and Nightly, are still ahead.

## Decision and rationale

- **The output is a folder, not one file.** The download is a `chrome/` folder for the Firefox profile with two stylesheets, `userChrome.css` and `userContent.css`, because Firefox applies only the latter inside icons ([how the restore is derived](derived-restore.md)). No second pref is needed for them. It requires `toolkit.legacyUserProfileCustomizations.stylesheets = true` in `about:config`.
- **Installation stays manual.** Users install the folder by hand; there is no extension.
- **Distribution is a static site on GitHub Pages,** with no backend. It offers the downloads with install instructions per operating system.
- **One download per supported Firefox version,** at least the current release, the current beta, and Nightly, built by the pipeline. It was also "not in the user's browser" until the owner's decision of 2026-12-10 below, which lets the visitor's browser assemble a download from files the pipeline built and checked.
- **Users can select parts of the restore** (owner, 2026-12-10). The site shows checkboxes, and the visitor's browser assembles the zip from finished files that the pipeline built and checked; nothing is generated in the browser. This amends "not in the user's browser" above and the site's "no script" ([publication](../topics/publication.md)). The pipeline checks every choice it offers.
  - **The parts** (owner, 2026-12-10): "Proton base", Proton's colours for the whole window and with them many of its rounded corners and spacings, included whenever an area is ticked; five areas, "Tabs", "Toolbars and window", "Address bar", "Sidebar", and "Menus and panels", each of which brings Proton's shapes to its part of the window; and "Proton icons", `userContent.css`. All are ticked by default, and the site refuses a download with nothing ticked.
  - **What is checked** (owner, 2026-12-10): in each combination the ticked areas equal the whole restore, the base equals the whole restore's tokens everywhere, and restyling speed is measured in CI on all three systems. The agent's reading adds the exception for layout values that follow a neighbouring area's size, and limits on start-up and size ([selectable parts](selectable-parts.md)).
  - **Why a shared base.** The owner first asked for six checkboxes, one per area plus the icons, with no colours checkbox, so that each area would bring its own colours and shapes. Exact parts per area failed the limits measured for them on restyling, start-up time, and size, and a base shared by every area with parts for shapes passed them on Linux once copies of rules never needed were dropped, with a thin margin on restyling ([selectable parts](selectable-parts.md)).
  - **Until the area parts are built,** the site offers the first two parts: "Proton look", `userChrome.css`, and "Proton icons".
- **The 162.0 release first.** The owner decided on 2026-12-09 that the first download is for the 162.0 release, ahead of Developer Edition and Nightly. The order it replaces, Developer Edition and Nightly first (agent's choice), rested on release users keeping the pref until 162, but 162.0 locks it on as well ([Firefox builds](../topics/firefox-builds.md)).
- **A release is a tag.** Creating the tag triggers the build of the site, so every download comes from one commit. Creating a tag needs the owner's confirmation ([branches and merging](branching.md)). The owner confirmed on 2026-12-09 the tag, the release, and setting up the site once the 162.0 folder is ready, on the condition that the agent tells the owner before it creates the tag.
- **One download per system.** Each system's runner generates and verifies its own restore, and the three differ, so a release offers a zip per Firefox version and system, each with the `chrome/` folder and the MPL-2.0 licence text (agent's choice, 2026-12-09). The site and a GitHub release of the tag offer the same zips; how they are built is in [publication](../topics/publication.md).
- **Installed themes keep their colours.** The restore must not take away what a theme sets, since many people use one. This is a condition of the first release, not a known limitation to publish. How (agent's choice, 2026-12-09): the restore's tokens on the root element give way to the values a theme sets there, token by token, as Firefox's own declarations do, so that shapes and spacing stay Proton's under a theme ([restore generation](../topics/restore-generation.md)); the restore check runs with the built-in Alpenglow theme ([restore check](../topics/restore-check.md)).
- **State what cannot be restored.** Publish a "not restorable" list alongside the download and keep it accurate as the project learns more. It also holds behaviours no check can measure.

## Why not an extension

Checked in the 161.0 release build on 2026-11-29. An ordinary theme can set 42 colours, three images, and six layout-free properties, and nothing about shape, spacing, or icons. Loading CSS into the browser UI from an extension needs a theme experiment, and `AddonSettings.sys.mjs` makes experiments unavailable in official releases ("Official releases ignore this preference"); they work only on Nightly, Developer Edition, and unbranded builds. A script loader installed into Firefox's program folder could reach behaviour that CSS cannot, at the cost of admin rights and of running privileged code. Neither that nor a theme experiment for Nightly and Developer Edition is planned.

## Open

People's own `userChrome.css` and `userContent.css`, the profile folders of Flatpak, Snap, Developer Edition, and Nightly, and the `github-pages` environment's rule for tags are settled in [publication](../topics/publication.md).
