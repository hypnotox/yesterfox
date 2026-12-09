---
type: Project Topic
title: Automation
description: What the CI and Reference workflows run, on which systems, and what their report artifacts hold; read before changing a workflow, the gate, or the npm scripts.
paths:
  - '.github/**'
  - 'package.json'
  - 'biome.json'
  - 'tsconfig.json'
  - '.nvmrc'
  - 'awf'
  - '.awf/**'
---

# Automation

Two workflows run on every push to the repository; CI also runs on pull requests, Reference does not. Actions are pinned by commit hash.

- **CI** (`.github/workflows/ci.yml`) runs the gate, `npm run check`, on Ubuntu: Biome, `tsc --noEmit`, the unit tests, and `./awf check` for the docs. It starts no browser. The `./awf` wrapper downloads the release pinned in `.awf/bootstrap.sh` on first use, checked against that release's own checksums, and supports Linux and macOS, so the gate does not run on Windows. Update the pin as `./awf docs integration` describes.
- **Reference** (`.github/workflows/reference.yml`) runs on `ubuntu-24.04`, `windows-2025`, and `macos-15`. Each job installs the pinned Firefox 161.0 (cached under `.cache/`, keyed on `src/firefox/pins.ts`), runs `npm run verify:reference` and, also when that fails, `npm run verify:restore`, and uploads `out/` as the artifact `reference-<runner>`, also when a step fails.

The artifact is how Windows and macOS results reach an agent, who can run only the Linux build locally:

- `out/reference/`: the instrument check's reports, including the `elements.txt`, `properties.txt`, and `icons.txt` from which the Windows and macOS lists under `reference/` are refreshed, and `noise-<scene>-<state>.json` when two captures of a scene differ, `noise-icons.json` when the icons do or are not the recorded ones ([measurement](measurement.md)).
- `browsers.json` in each of the two folders: what became of every browser the check started, with its timings and any process it left running ([Firefox builds](firefox-builds.md)). The restore check also prints, once per job, the output of a browser of the first idle capture after the icons, to compare with that of a browser that failed, which is printed whenever one fails.
- `out/restore/`: the generated `chrome/` folder, `probe.json` (the stylesheets the generator read), `derivation.json`, `icons.json`, `summary.json`, `remaining-<scene>-<state>.json`, and `problems-<scene>-<state>.json` when a comparison of two captures found something ([restore check](restore-check.md)). A probe from another system can be used to reproduce that system's stylesheet on Linux ([restore generation](restore-generation.md)).

Download a run's artifacts with `gh run download <run id>`. A push to a branch cancels that branch's run in progress, and a run whose job had already failed then says `cancelled`. Before taking a later green run for merging, read the jobs of the cancelled runs (`gh run view <run id> --json jobs`): a failed job, or a failed step of a cancelled job, is a failure whatever its run is called ([branches and merging](../decisions/branching.md)).

## What `main` requires

Work reaches `main` through a pull request that an agent merges once it is green ([branches and merging](../decisions/branching.md)). GitHub enforces it with branch protection on `main`, read with `gh api repos/{owner}/{repo}/branches/main/protection`:

- a pull request, with no approving review;
- the checks `gate`, `reference (linux)`, `reference (windows)`, and `reference (macos)`, each from GitHub Actions, on a branch that contains current `main`;
- no force-push and no deletion, for administrators too.

The repository allows merge commits only and deletes a branch when its pull request is merged. The checks are those of the push to the branch. A check is named after its job and not its runner, so a newer runner changes nothing here; renaming a job would, and changing these settings needs the owner's confirmation.

The scheduled runs against Beta and Nightly and the guards still to build are in the [roadmap](../roadmap.md).
