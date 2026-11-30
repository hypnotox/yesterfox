---
type: Architecture Decision
title: Licences
description: Yesterfox's own code is AGPL-3.0-only, and everything copied or adapted from Firefox, including the shipped chrome folder, is MPL-2.0; read before committing or shipping any file that comes from a Firefox build.
decision_status: active
status: stable
---

# Decision: licences

Decided by the owner on 2026-11-28 and in effect for the code. No file from Firefox has been committed yet.

## Decision and rationale

- **The project's own code is AGPL-3.0-only,** as in the owner's other public projects.
- **Files copied or adapted from Firefox's own files,** such as CSS and SVGs, are MPL-2.0. Keep their licence headers intact and commit them only together with an MPL-2.0 licence file that covers them. The repository is public, so committing them is publishing them.
- **The shipped `chrome/` folder is MPL-2.0 as a whole.**
- **What the project measures about a build,** such as the lists under `reference/`, is project data, not a copy of Firefox's files.

The two licences can live together: MPL 2.0 lists AGPL 3.0 as a Secondary License, and no file in the unpacked 161.0b2 archives carries the "Incompatible With Secondary Licenses" notice (observed).

## Consequences

- The generated restore under `out/` is derived from Firefox's stylesheets and is MPL-2.0; `out/` is not committed.
- Not every Firefox file is MPL-2.0. Of the 784 CSS files and 1,154 SVGs in the 161.0b2 archives, 682 and 1,050 carry an MPL 2.0 header; the rest have none, and a few mention CC0 or Apache (observed). Check each such file's licence before committing it. The outlines in `userContent.css` come from 208 icon files of 161.0, all of which carry an MPL 2.0 header (observed, Linux). What is published with the restore needs the licence text beside it.
