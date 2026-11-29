# Agent guide

Yesterfox generates and verifies a `userChrome` restore of the previous Firefox look for current Firefox. The project is public and agent-managed: agents implement, review, merge, and release, and the owner steps in only on problems.

[handoff.md](handoff.md) is the project brief: goals, settled direction, decisions, evidence, and open questions. Read it before substantial work. Record each new decision there until project docs replace it.

## Repository rules

- Yesterfox's own code is AGPL-3.0-only. Files copied or adapted from Firefox's own files, such as CSS and SVGs, are MPL-2.0: keep their licence headers, and commit them only together with an MPL-2.0 licence file that covers them. The shipped `chrome/` folder is MPL-2.0 as a whole. What the project measures about a build, such as the lists under `reference/`, is project data, not a copy of Firefox's files.
- Pushing publishes. Never commit credentials, tokens, or machine-specific absolute paths.
- Measure with the pinned Firefox binary under test, never a system Firefox.
- Start every browser through `withBrowser` in `src/firefox/session.ts`. It holds the settings that keep a build's UI fixed, so that everything that looks at a running browser looks at the same one.
- Add a dependency only when code uses it; nobody upgrades dependencies by hand.

## Commands

- `npm ci`: install the locked dependencies.
- `npm run check`: lint, type check, and tests. Run it before every commit; CI runs the same gate.
- `npm run format`: apply formatting and safe lint fixes.
- `npm run verify:reference`: check the measuring instrument against the pinned Firefox 161.0 reference build, downloaded into `.cache/`. In default, compact, and dark states, two captures of Proton must be identical, Nova must differ from Proton in the known places listed in `src/verify/instrument.ts`, and Proton's elements and properties must be exactly those recorded under `reference/`. Reports go to `out/reference/`. The Reference workflow runs it on Linux, Windows, and macOS.
- `npm run verify:restore`: generate the restore from the pinned build's own stylesheets into `out/restore/chrome/` and check what it does to that build in the same three states. Firefox must load every declaration as written. The restore must change nothing on Proton and nothing that Nova had not changed. With it, every token must have Proton's value on every element, the known differences listed in `src/verify/restore.ts` must be put back, and so must everything else Nova changes, except on the elements listed there as not restored. The parts of the window listed in `src/generate/structure.ts` are left to Nova and must have Nova's tokens. Reports go to `out/restore/`; `derivation.json` lists what the generator could not carry over or left alone.
- `npm run verify:reference -- --update-reference`: record this system's element and property lists. Only do this for a deliberate change to what is captured, never to make a failing check pass. The Windows and macOS lists can only come from the Reference workflow's report artifacts (`elements.txt` and `properties.txt`).

TypeScript runs directly under Node (24 or later, current LTS in CI) with no build step, so use only erasable syntax: no enums, namespaces, or parameter properties. Import local modules with their `.ts` extension.
