---
type: Architecture Decision
title: Output and distribution
description: The restore ships as a chrome folder that users install by hand, offered per Firefox version on a static GitHub Pages site together with the list of what cannot be restored; read before building the site, the release, or the install instructions.
decision_status: accepted
status: draft
---

# Decision: output and distribution

Agreed with the owner on 2026-11-28 (hosting and manual installation decided on 2026-11-28 and 2026-11-29; first users, releases, and themes on 2026-11-30). Not yet in effect: the generator writes the folder, but nothing is published and no site exists.

## Decision and rationale

- **The output is a folder, not one file.** The download is a `chrome/` folder for the Firefox profile with two stylesheets, `userChrome.css` and `userContent.css`, because Firefox applies only the latter inside icons ([how the restore is derived](derived-restore.md)). No second pref is needed for them. It requires `toolkit.legacyUserProfileCustomizations.stylesheets = true` in `about:config`.
- **Installation stays manual.** Users install the folder by hand; there is no extension.
- **Distribution is a static site on GitHub Pages,** with no backend. It offers the downloads with install instructions per operating system.
- **One download per supported Firefox version,** at least the current release, the current beta, and Nightly, built by the pipeline and not in the user's browser.
- **Developer Edition and Nightly first.** The owner expects the first users there: from 162 the pref is locked on, so people on those channels already have Nova without a way back, and have complained, while release users still have the pref until 162. So the first downloads are for Developer Edition and Nightly, with the current release following (agent's choice, from that expectation).
- **A release is a tag.** Creating the tag triggers the build of the site, so every download comes from one commit. Creating a tag needs the owner's confirmation ([branches and merging](branching.md)).
- **Installed themes keep their colours.** The restore must not take away what a theme sets, since many people use one. This is a condition of the first release, not a known limitation to publish.
- **State what cannot be restored.** Publish a "not restorable" list alongside the download and keep it accurate as the project learns more. It also holds behaviours no check can measure.

## Why not an extension

Checked in the 161.0 release build on 2026-11-29. An ordinary theme can set 42 colours, three images, and six layout-free properties, and nothing about shape, spacing, or icons. Loading CSS into the browser UI from an extension needs a theme experiment, and `AddonSettings.sys.mjs` makes experiments unavailable in official releases ("Official releases ignore this preference"); they work only on Nightly, Developer Edition, and unbranded builds. A script loader installed into Firefox's program folder could reach behaviour that CSS cannot, at the cost of admin rights and of running privileged code. Neither that nor a theme experiment for Nightly and Developer Edition is planned.

## Open

- People may have a `userChrome.css` or `userContent.css` of their own; copying the folder over them loses them, and text added to the end of such a file is not valid, because the namespaces at its start come too late. The install instructions need to say how to combine them; `@import` is the way that works (reported).
- Flatpak and Snap keep profiles in different locations; the install instructions need to cover them.
- How the generator keeps the colours of installed themes is not designed; today they lose some ([roadmap](../roadmap.md)).
- Developer Edition and Nightly use profiles of their own; the install instructions need to say how to find the right one.
- GitHub's `github-pages` environment lets only the default branch deploy unless told otherwise, so a build started by a tag may need that setting changed. Check it when the site is built.
