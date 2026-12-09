---
type: Project Topic
title: Publication
description: How a release tag becomes the GitHub Pages site and a GitHub release, what the site generator checks and builds, the facts behind the install instructions, and what the owner must set up before the first tag; read before changing the site, its generator, the Release workflow, or the install instructions.
paths:
  - 'src/site/**'
  - 'src/build-site.ts'
  - 'tests/site/**'
  - '.github/workflows/release.yml'
  - 'LICENSE-MPL-2.0'
---

# Publication

A release is a tag `v*` on a commit of `main` ([distribution](../decisions/distribution.md)). Pushing it starts the Release workflow, which publishes a static site on GitHub Pages and a GitHub release of the tag with the same downloads. Nothing has been published yet: the repository's Pages settings below are not made and no tag exists.

## The release

`.github/workflows/release.yml` runs four jobs in order, each only if the one before passed:

1. `guard` fails unless `origin/main` contains the tagged commit.
2. `verify` calls the Reference workflow on the tagged commit: the same matrix, both checks on all three systems, and its `site` job ([automation](automation.md)).
3. `deploy` takes the artifact `site` of that run and deploys it to Pages, in the environment `github-pages`.
4. `release` attaches the site's zips to a GitHub release of the tag, creating it or, on a re-run, replacing its files.

So every published file comes from the tagged commit, and nothing is published unless every system's checks passed. If `deploy` or `release` fails, for example on the environment's rules, fix the cause and re-run the failed jobs of the same run; their files stay those of the same commit. The site holds only the current release's downloads; older ones stay on their GitHub releases.

## What the owner sets up before the first tag

Not done yet; each is a change to the repository's settings, which agents do not make.

1. Settings → Pages → Build and deployment → Source: **GitHub Actions**. This creates the environment `github-pages`.
2. Settings → Environments → `github-pages` → Deployment branches and tags: add a tag rule `v*` beside `main`. By default the environment lets only the default branch deploy, and a tag is refused with "Tag … is not allowed to deploy to github-pages due to environment protection rules" (third-party: GitHub's documentation and community discussion 39054). Check it with `gh api repos/hypnotox/yesterfox/environments/github-pages/deployment-branch-policies`.
3. Optional: set the repository's homepage to the site, `https://hypnotox.github.io/yesterfox/`.

Then creating the tag publishes ([branches and merging](../decisions/branching.md)). The tag names a version of Yesterfox, not of Firefox; the scheme is not decided, and `v0.1.0` is the suggestion.

## The site generator

`npm run site -- --from <folder>` builds the site into `out/site/` from the report artifacts of one Reference run, one folder per artifact as `gh run download <run id> -D <folder>` writes them. `--tag` names the release (`preview` by default) and `--commit` the full commit hash for the footer. `src/build-site.ts` wires the steps in `src/site/`:

- `inputs.ts` reads each folder's `reference/summary.json`, `restore/summary.json`, and `restore/chrome/`, and refuses the set unless every system is there once, every restore check found no problems, all runs measured the same target build and used the same reference build, and each stylesheet starts with the restore's licence header and `userChrome.css` sets the marker that its check measured. The Firefox version offered is the target that the runs' instrument check measured (`target` in `reference/summary.json`), today 162.0. Until the restore check judges the restore on that target ([roadmap](../roadmap.md), item 1), a passing run does not show that it works there, so no tag may be created before then.
- `downloads.ts` packs each system's restore into `yesterfox-<tag>-firefox-<version>-<system>.zip`, with `chrome/userChrome.css`, `chrome/userContent.css`, and `chrome/LICENSE-MPL-2.0.txt`, the licence text from `LICENSE-MPL-2.0`. `zip.ts` writes the archive itself, deflated and with a fixed timestamp, so the same files give the same bytes. `unzip -t`, `7z t`, and Python's `zipfile -t` accept the zips (tested, 2026-12-09).
- `not-restorable.ts` builds the "not restorable" list: the items of the section "What the restore cannot bring back" of the [project topic](project.md), published as written, and for each version the `what` of every entry in `src/verify/accepted.ts` for that version, once per sentence with the systems it is on.
- `site.ts` writes `index.html` and `style.css`: plain HTML and CSS with no script, no images, and no Mozilla logos, which say that the project is independent of Mozilla. Everything from data is escaped.

The site lists downloads by Firefox version from data, so a later target needs another version in what `build-site.ts` passes, not another page. Run the generator on a run's artifacts and open `out/site/index.html` to see the site before a release. The Reference workflow builds it on every push as the artifact `site`, with the tag `preview` on a branch.

## Facts behind the install instructions

All for Linux unless named, on the pinned builds:

- **`@import` keeps a user's own stylesheets.** With the restore in `chrome/yesterfox/` and the user's `userChrome.css` starting with `@import url("yesterfox/userChrome.css");` followed by an `@namespace` and a rule of the user's, the marker read the restore's value without `-layer-order-reversed`, and the user's rule applied, on 162.0 and 161.0 (tested, 2026-12-09). The same for `userContent.css`: on `about:preferences` the imported sheet held all 1,072 rules of the restore's `userContent.css`, as many as when it is the profile's own, and the user's rule after the import applied, on both builds (tested, 2026-12-09). An `@import` must come before every other rule but `@charset` and `@layer` statements, so it goes first.
- **The profile folder on Linux.** 162.0 creates a new profile under `~/.config/mozilla/firefox/` when `~/.mozilla/firefox/` does not exist, and under the latter when it does (tested, 2026-12-09, with `--CreateProfile` and an empty home). Snap keeps profiles under `~/snap/firefox/common/.mozilla/firefox/`, and Flatpak under `~/.var/app/org.mozilla.firefox/` (third-party). The instructions therefore send people to `about:support` first.
- **`about:support` names the folder** in the table "Application Basics" as "Profile Folder", "Profile Directory" on Linux, with a button "Open Folder" on Windows, "Show in Finder" on macOS, and "Open Directory" elsewhere (observed in 162.0's `aboutSupport.ftl`). It shows the profile of the Firefox it runs in, so it also finds the right folder for Developer Edition and Nightly.
- **The pref** `toolkit.legacyUserProfileCustomizations.stylesheets` must be `true` for Firefox to load either stylesheet ([distribution](../decisions/distribution.md)).
