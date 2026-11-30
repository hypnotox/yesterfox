---
type: Architecture Decision
title: Technology stack
description: TypeScript run directly by Node with no build step, postcss for CSS, an in-repo Marionette client, locked dependencies, and Vitest, Biome, and tsc as the gate; read before adding a dependency, a build step, or another language.
decision_status: active
status: stable
---

# Decision: technology stack

Decided by the owner on 2026-11-28 and in effect for the harness, the generator, and the checks. The site does not exist yet.

## Decision and rationale

- **TypeScript run directly by the current Node LTS, with no build step,** for the harness, generator, comparator, and site build. Node strips the types, so only erasable syntax is allowed (`AGENTS.md`).
- **`postcss` for CSS.** It parsed all 784 CSS files of the 161.0b2 archives and wrote every one back byte-identically. `lightningcss` failed on all 99 files that mention the Nova pref, and `css-tree` reported recoverable parse errors in 285 files (observed).
- **A small in-repo Marionette client** over a raw socket (`src/marionette/`). Mozilla's Python `marionette_driver` also drives the build and is the fallback if launching from Node stops working on Windows or macOS.
- **`fflate` for `omni.ja`,** when code first needs the archives outside a browser; nothing does yet. The stylesheets come from a running browser ([how the restore is derived](derived-restore.md)), and the list of SVG files is read there with Firefox's own reader. `fflate`, `adm-zip`, and `yauzl` all read both archives (reported); Python's `zipfile` cannot (observed).
- **Add each dependency when code first uses it.** Dependencies are locked: `package-lock.json` is committed and CI installs with `npm ci`, so a scheduled failure means Firefox changed, not a dependency. Nobody upgrades dependencies by hand. The `awf` binary is pinned by version outside `package-lock.json` ([automation](../topics/automation.md)).
- **The gate is Vitest, Biome, and `tsc --noEmit`** (`npm run check`), with `./awf check` for the docs.
- **The site is built by a small script with no framework.**

## Consequences

- A function that runs inside Firefox is sent as its source text (`fn.toString()`), so it must be self-contained: no imports and no references to anything outside its own body.
- Biome cannot parse `@media -moz-pref(...)`, so it must not be pointed at Firefox's CSS, and it skips JSON files over 1 MiB.
- Node 24.20 and 26.8 both ran the gate when the project was set up.
