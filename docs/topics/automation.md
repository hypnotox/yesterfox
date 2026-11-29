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

Two workflows run on every push; CI also runs on pull requests, Reference does not yet. Actions are pinned by commit hash.

- **CI** (`.github/workflows/ci.yml`) runs the gate, `npm run check`, on Ubuntu: Biome, `tsc --noEmit`, the unit tests, and `./awf check` for the docs. It starts no browser. The `./awf` wrapper downloads the release pinned in `.awf/bootstrap.sh` on first use, checked against that release's own checksums, and supports Linux and macOS, so the gate does not run on Windows. Update the pin as `./awf docs integration` describes.
- **Reference** (`.github/workflows/reference.yml`) runs on `ubuntu-24.04`, `windows-2025`, and `macos-15`. Each job installs the pinned Firefox 161.0 (cached under `.cache/`, keyed on `src/firefox/pins.ts`), runs `npm run verify:reference` and `npm run verify:restore`, and uploads `out/` as the artifact `reference-<runner>`, also when a step fails.

The artifact is how Windows and macOS results reach an agent, who can run only the Linux build locally:

- `out/reference/`: the instrument check's reports, including the `elements.txt` and `properties.txt` from which the Windows and macOS lists under `reference/` are refreshed ([measurement](measurement.md)).
- `out/restore/`: the generated `chrome/` folder, `probe.json` (the stylesheets the generator read), `derivation.json`, `summary.json`, `remaining-<scene>-<state>.json`, and `problems-<scene>-<state>.json` when a check found something ([restore check](restore-check.md)). A probe from another system can be used to reproduce that system's stylesheet on Linux ([restore generation](restore-generation.md)).

Download a run's artifacts with `gh run download <run id>`.

Development happens on a pushed branch because the three-system workflows run there ([operating model](../decisions/operating-model.md)). A failing run blocks nothing yet; the guards still to build, and the scheduled runs against Beta and Nightly, are in the [roadmap](../roadmap.md).
