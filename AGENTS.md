# Agent guide

Yesterfox generates and verifies a `userChrome` restore of the previous Firefox look for current Firefox. The project is public and agent-managed: agents implement, review, merge, and release, and the owner steps in only on problems.

[handoff.md](handoff.md) is the project brief: goals, settled direction, decisions, evidence, and open questions. Read it before substantial work. Record each new decision there until project docs replace it.

## Repository rules

- Yesterfox's own code is AGPL-3.0-only. Files extracted or derived from Firefox are MPL-2.0: keep their licence headers, and commit them only together with an MPL-2.0 licence file that covers them. The shipped `chrome/` folder is MPL-2.0 as a whole.
- Pushing publishes. Never commit credentials, tokens, or machine-specific absolute paths.
- Measure with the pinned Firefox binary under test, never a system Firefox.
- Add a dependency only when code uses it; nobody upgrades dependencies by hand.

## Commands

- `npm ci`: install the locked dependencies.
- `npm run check`: lint, type check, and tests. Run it before every commit; CI runs the same gate.
- `npm run format`: apply formatting and safe lint fixes.
- `npm run verify:reference`: check the measuring instrument against the pinned Firefox 161.0 reference build, downloaded into `.cache/`. Repeat captures of Proton must agree, Nova must differ from Proton in known places, and Proton must contain the elements recorded under `reference/`. Reports go to `out/reference/`. The Reference workflow runs it on Linux, Windows, and macOS.

TypeScript runs directly under Node (24 or later, current LTS in CI) with no build step, so use only erasable syntax: no enums, namespaces, or parameter properties. Import local modules with their `.ts` extension.
