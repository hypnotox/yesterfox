---
type: Architecture Decision
title: Output and distribution
description: The restore ships as a chrome folder that users install by hand, offered per Firefox version on a static GitHub Pages site together with the list of what cannot be restored; read before building the site, the release, or the install instructions.
decision_status: accepted
status: draft
---

# Decision: output and distribution

Agreed with the owner on 2026-11-28 (hosting and manual installation decided on 2026-11-28 and 2026-11-29). Not yet in effect: the generator writes the folder, but nothing is published and no site exists.

## Decision and rationale

- **The output is a folder, not one file.** Icons cannot be restyled from CSS, so the download is a `chrome/` folder (`userChrome.css` plus assets) for the Firefox profile. It requires `toolkit.legacyUserProfileCustomizations.stylesheets = true` in `about:config`.
- **Installation stays manual.** Users install the folder by hand; there is no extension.
- **Distribution is a static site on GitHub Pages,** with no backend. It offers the downloads with install instructions per operating system.
- **One download per supported Firefox version,** at least the current release and the current beta, built by the pipeline and not in the user's browser.
- **State what cannot be restored.** Publish a "not restorable" list alongside the download and keep it accurate as the project learns more. It also holds behaviours no check can measure.

## Why not an extension

Checked in the 161.0 release build on 2026-11-29. An ordinary theme can set 42 colours, three images, and six layout-free properties, and nothing about shape, spacing, or icons. Loading CSS into the browser UI from an extension needs a theme experiment, and `AddonSettings.sys.mjs` makes experiments unavailable in official releases ("Official releases ignore this preference"); they work only on Nightly, Developer Edition, and unbranded builds. A script loader installed into Firefox's program folder could reach behaviour that CSS cannot, at the cost of admin rights and of running privileged code. Neither that nor a theme experiment for Nightly and Developer Edition is planned.

## Open

- A second pref, `svg.context-properties.content.enabled = true`, is reported to be needed for bundled icons to take the toolbar colour. Confirm it on the pinned release build when icons are built.
- Flatpak and Snap keep profiles in different locations; the install instructions need to cover them.
- Installed themes lose some colours under the restore; the owner decides how the generator keeps them before the first release ([roadmap](../roadmap.md)).
