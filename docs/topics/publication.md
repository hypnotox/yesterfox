---
type: Project Topic
title: Publication
description: How a release tag becomes the GitHub Pages site and a GitHub release, what the site generator checks and builds, how the download picker assembles a zip of one part, the facts behind the install instructions, and the repository settings that publishing needs; read before changing the site, its generator, the picker, the Release workflow, or the install instructions.
paths:
  - 'src/site/**'
  - 'src/build-site.ts'
  - 'tests/site/**'
  - '.github/workflows/release.yml'
  - 'LICENSE-MPL-2.0'
---

# Publication

A release is a tag `v*` on a commit of `main` ([distribution](../decisions/distribution.md)). Pushing it starts the Release workflow, which publishes a static site on GitHub Pages and a GitHub release of the tag with the same downloads. The first release is `v0.1.0`, on afe6da7 (2026-12-10); which run published it is in the [roadmap](../roadmap.md).

## The release

`.github/workflows/release.yml` runs four jobs in order, each only if the one before passed:

1. `guard` fails unless `origin/main` contains the tagged commit. It guards against a tag on the wrong commit by mistake, not against someone who may push tags: a tag runs the workflow as its own commit has it, so a commit without the guard skips it. Only the tag ruleset below limits who can publish.
2. `verify` calls the Reference workflow on the tagged commit: the same matrix, both checks on all three systems, and its `site` job ([automation](automation.md)). That job runs only for a tag, and a called workflow sees the push of the tag that started Release.
3. `deploy` takes the artifact `site` of that run and deploys it to Pages, in the environment `github-pages`. Deployments of all tags share the concurrency group `pages`, so one never cancels or interleaves with another; the last to finish is the site.
4. `release` attaches the site's zips of the whole restore, `downloads/*.zip`, to a GitHub release of the tag, creating it or, on a re-run, replacing its files. The zips of one part exist only in the visitor's browser, so the release has none.

So every published file comes from the tagged commit, and nothing is published unless every system's checks passed. If `deploy` or `release` fails, for example on the environment's rules, fix the cause and re-run the failed jobs of the same run; their files stay those of the same commit. Re-running `deploy` of an older tag puts that tag's site back over a newer one. The site holds only the current release's downloads; older ones stay on their GitHub releases.

## The repository settings that publishing needs

Made on 2026-12-10 by the agent, with the owner's go-ahead in the session; each is a change to the repository's settings, which needs the owner's confirmation ([branches and merging](../decisions/branching.md)).

1. **Pages is built by GitHub Actions** (Settings → Pages → Build and deployment → Source), which creates the environment `github-pages`. The site is `https://hypnotox.github.io/yesterfox/`. Check that `build_type` is `workflow` with `gh api repos/hypnotox/yesterfox/pages`.
2. **The environment `github-pages` lets tags `v*` deploy**, with a tag rule beside the branch rule `main` (Settings → Environments → `github-pages` → Deployment branches and tags). By default the environment lets only the default branch deploy, and a tag is refused with "Tag … is not allowed to deploy to github-pages due to environment protection rules" (third-party: GitHub's documentation and community discussion 39054). Check it with `gh api repos/hypnotox/yesterfox/environments/github-pages/deployment-branch-policies`, which lists `main` of type `branch` and `v*` of type `tag`.
3. **The tag ruleset "Release tags"** restricts creating, updating, and deleting `refs/tags/v*`, so that not everyone who may push can publish by pushing a tag, since the environment's rule matches the tag's name and not who made it. Its bypass list holds the repository's admin role (`RepositoryRole` 5). The agent's credentials hold that role too, so for an agent the rule in `AGENTS.md` that a tag needs the owner's confirmation stays the only limit. Check it with `gh api repos/hypnotox/yesterfox/rulesets`, then `gh api repos/hypnotox/yesterfox/rulesets/<id>` for its conditions, rules, and bypass list.
4. **The repository's homepage** is the site. Check it with `gh api repos/hypnotox/yesterfox --jq .homepage`.

Creating a tag publishes ([branches and merging](../decisions/branching.md)); who creates it is in [distribution](../decisions/distribution.md). The tag names a version of Yesterfox, not of Firefox; the first was `v0.1.0`, and the scheme beyond it is not decided.

## The site generator

`npm run site -- --from <folder>` builds the site into `out/site/`, or into the folder `--out` names inside `out/`, which it deletes first and refuses anywhere else, from the report artifacts of one Reference run, one folder per artifact as `gh run download <run id> -D <folder>` writes them. `--tag` names the release (`preview` by default) and `--commit` the full commit hash for the footer. `--serve [<port>]` then serves the site on `http://127.0.0.1:<port>/`, 8000 by default, since the picker fetches files, which a page opened from disk cannot. `src/build-site.ts` wires the steps in `src/site/`:

- `inputs.ts` reads each folder's `reference/summary.json`, the run's `restore/summary.json`, and every `restore/target-<version>/`: its `summary.json`, the restore check's judgement of that target's own restore with its `version`, `buildId`, `choices`, and `problems`, and the folder of each choice it judged: `chrome/`, `chrome-look/`, and `chrome-icons/` ([selectable parts](../decisions/selectable-parts.md)). It refuses the set unless:
  - every system is there once, and neither check found problems on any system;
  - every system judged the same target builds and used the same reference build, and each judgement names the system and reference build of its run;
  - each target's judgement names all three choices, each in its folder and measured in at least one window and at one icon URL;
  - every stylesheet starts with the restore's licence header and has the SHA-256 that the judgement names, and each `userChrome.css` sets the marker that its choice's judgement names;
  - the look's `userChrome.css` and the icons' `userContent.css` are the whole restore's byte for byte, and the other sheet of each is exactly `assembleStylesheets` of no parts, which proves that it holds no rules.

  The site offers exactly the versions judged, each with its own restore, so it never offers a version that no check judged its restore on; the instrument's own `target` in `reference/summary.json` is not read. Today the restore check judges one target, 162.0. Its accepted differences for 162.0 cover Linux and macOS, from the artifacts of Reference run 48428914497, and Windows, from those of Reference runs 48562425375 and 48565477150; which runs passed with them, and which run published the three 162.0 zips, is in the [roadmap](../roadmap.md). A run where the check fails on any system is refused, and a tag built from it cannot publish.
- `downloads.ts` packs each target's restore for each system into `yesterfox-<tag>-firefox-<version>-<system>.zip`, with `chrome/userChrome.css`, `chrome/userContent.css`, and `chrome/LICENSE-MPL-2.0.txt`, the licence text from `LICENSE-MPL-2.0`. `zip.ts` writes the archive itself, deflated and with a fixed timestamp, so the same files give the same bytes. `unzip -t`, `7z t`, and Python's `zipfile -t` accept the zips (tested, 2026-12-09). For each such zip it also lists the zips of one part, `…-look.zip` and `…-icons.zip`, with the same three entries: the part's stylesheet and the other without rules. Their files go to `parts/<sha256>.css` and `parts/<sha256>.txt`, named by their content, so the sheets without rules, which every system shares, and the licence are there once. It states each such zip's SHA-256 and size as the picker will assemble it, computed with the picker's own functions.
- `picker.ts` is the site's one script, `picker.js`: its functions shipped as their source text, the way the scripts sent to Firefox are, under an AGPL-3.0-only header. With both parts ticked a link gives the zip of the whole restore. With one, the picker fetches that zip's files, checks each one's SHA-256, stores them in a zip without compression, and offers it as a download only if its SHA-256 is the one the page shows; otherwise it says what failed and downloads nothing. With neither ticked the links are disabled and it says why. `zipContainer` there lays out every zip of the site, the deflated ones of `zip.ts` included, which came out byte for byte as before. `unzip -t`, `7z t`, and Python's `zipfile -t` accept a stored zip of the look (tested, 2026-12-10). In the pinned 162.0 on Linux, with the site built from each system's restore derived again from the probes of Reference run 48572840016 and served by `--serve`, the policy let the picker run; it showed the checkboxes, put the look's and the icons' zips together with the hashes shown, refused a part file changed on disk by its name, and disabled the links with neither ticked (tested, 2026-12-10). `tests/site/picker.test.ts` and `tests/site/build-site.test.ts` run the text of `picker.js` on its own in Node against the site's files.
- `not-restorable.ts` builds the "not restorable" list: the items of the section "What the restore cannot bring back" of the [project topic](project.md), published as written, and for each version the `what` of every entry in `src/verify/accepted.ts` for that version, once per sentence with the systems it is on: first what is not put back, then what the target lacks, then what it adds.
- `site.ts` writes `index.html`, `style.css`, and `picker.js`: HTML and CSS with no images and no Mozilla logos, which say that the project is independent of Mozilla, and the picker. Each version's two checkboxes, "Proton look" and "Proton icons", both ticked, are hidden until the picker shows them, so without script the page is the download table of the whole restore. Beside the checkboxes the page says what each part covers, that a part left out stays as the target has it, and that the "not restorable" list is about both parts together. The page carries the picker's manifest as a JSON data block, written so that it cannot end its element, and a Content Security Policy that allows only the site's own style sheet, script, and files (`CONTENT_SECURITY_POLICY`). Everything from data is escaped.

The site lists downloads by Firefox version from data: a later target is another judged `target-<version>` folder in the run, not another page or code. Run the generator on a run's artifacts with `--serve` and open the address it prints to see the site and try the picker before a release; `out/site/index.html` opened from disk shows the page, but the picker cannot fetch its files there. The Reference workflow builds it, as the artifact `site`, only for a tag; on a branch it skips the job, since the site refuses a run whose restore check found problems, as a branch's may still.

## Facts behind the install instructions

All for Linux unless named, on the pinned builds:

- **`@import` keeps a user's own stylesheets.** With the restore in `chrome/yesterfox/` and the user's `userChrome.css` starting with `@import url("yesterfox/userChrome.css");` followed by an `@namespace` and a rule of the user's, the marker read the restore's value without `-layer-order-reversed`, and the user's rule applied, on 162.0 and 161.0 (tested, 2026-12-09). The same for `userContent.css`: on `about:preferences` the imported sheet held all 1,072 rules of the restore's `userContent.css`, as many as when it is the profile's own, and the user's rule after the import applied, on both builds (tested, 2026-12-09). An `@import` must come before every other rule but `@charset` and `@layer` statements, so it goes first.
- **The profile folder on Linux.** 162.0 creates a new profile under `~/.config/mozilla/firefox/` when `~/.mozilla/firefox/` does not exist, and under the latter when it does (tested, 2026-12-09, with `--CreateProfile` and an empty home). Snap keeps profiles under `~/snap/firefox/common/.mozilla/firefox/`, and Flatpak under `~/.var/app/org.mozilla.firefox/` (third-party). The instructions therefore send people to `about:support` first.
- **`about:support` names the folder** in the table "Application Basics" as "Profile Folder", "Profile Directory" on Linux, with a button "Open Folder" on Windows, "Show in Finder" on macOS, and "Open Directory" elsewhere (observed in 162.0's `aboutSupport.ftl`). It shows the profile of the Firefox it runs in, so it also finds the right folder for Developer Edition and Nightly.
- **The pref** `toolkit.legacyUserProfileCustomizations.stylesheets` must be `true` for Firefox to load either stylesheet ([distribution](../decisions/distribution.md)).
