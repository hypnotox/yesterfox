---
type: Architecture Decision
title: Output and distribution
description: The restore ships as a chrome folder that users install by hand, offered per Firefox version on a static GitHub Pages site together with the list of what cannot be restored; read before building the site, the release, or the install instructions.
decision_status: accepted
status: draft
---

# Decision: output and distribution

Agreed with the owner on 2026-11-28 (hosting and manual installation decided on 2026-11-28 and 2026-11-29; first users, releases, and themes on 2026-11-30; the first target on 2026-12-09). Not yet in effect: the generator writes the folder, but nothing is published and no site exists.

## Decision and rationale

- **The output is a folder, not one file.** The download is a `chrome/` folder for the Firefox profile with two stylesheets, `userChrome.css` and `userContent.css`, because Firefox applies only the latter inside icons ([how the restore is derived](derived-restore.md)). No second pref is needed for them. It requires `toolkit.legacyUserProfileCustomizations.stylesheets = true` in `about:config`.
- **Installation stays manual.** Users install the folder by hand; there is no extension.
- **Distribution is a static site on GitHub Pages,** with no backend. It offers the downloads with install instructions per operating system.
- **One download per supported Firefox version,** at least the current release, the current beta, and Nightly, built by the pipeline and not in the user's browser.
- **The 162.0 release first.** The owner decided on 2026-12-09 that the first download is for the 162.0 release, ahead of Developer Edition and Nightly. The order it replaces, Developer Edition and Nightly first (agent's choice), rested on release users keeping the pref until 162, but 162.0 locks it on as well ([Firefox builds](../topics/firefox-builds.md)).
- **A release is a tag.** Creating the tag triggers the build of the site, so every download comes from one commit. Creating a tag needs the owner's confirmation ([branches and merging](branching.md)).
- **Installed themes keep their colours.** The restore must not take away what a theme sets, since many people use one. This is a condition of the first release, not a known limitation to publish. How (agent's choice, 2026-12-09): the restore's tokens on the root element give way to the values a theme sets there, token by token, as Firefox's own declarations do, so that shapes and spacing stay Proton's under a theme ([restore generation](../topics/restore-generation.md)); the restore check runs with the built-in Alpenglow theme ([restore check](../topics/restore-check.md)).
- **State what cannot be restored.** Publish a "not restorable" list alongside the download and keep it accurate as the project learns more. It also holds behaviours no check can measure.

## Why not an extension

Checked in the 161.0 release build on 2026-11-29. An ordinary theme can set 42 colours, three images, and six layout-free properties, and nothing about shape, spacing, or icons. Loading CSS into the browser UI from an extension needs a theme experiment, and `AddonSettings.sys.mjs` makes experiments unavailable in official releases ("Official releases ignore this preference"); they work only on Nightly, Developer Edition, and unbranded builds. A script loader installed into Firefox's program folder could reach behaviour that CSS cannot, at the cost of admin rights and of running privileged code. Neither that nor a theme experiment for Nightly and Developer Edition is planned.

## Open

- People may have a `userChrome.css` or `userContent.css` of their own; copying the folder over them loses them, and text added to the end of such a file is not valid, because the namespaces at its start come too late. The install instructions need to say how to combine them; `@import` is the way that works (reported).
- Flatpak and Snap keep profiles in different locations; the install instructions need to cover them.
- Developer Edition and Nightly use profiles of their own; the install instructions need to say how to find the right one.
- GitHub's `github-pages` environment lets only the default branch deploy unless told otherwise, so a build started by a tag may need that setting changed. Check it when the site is built.
