# Agent guide

Yesterfox generates and verifies a `userChrome` restore of the previous Firefox look ("Proton") for current Firefox ("Nova"). Nothing is published yet. The project is public and agent-managed: agents implement, review, merge, and release, and the owner steps in only on problems. Own the project's ongoing correctness as well as the change at hand; automated verification is its main defence, because nobody uses the result daily.

This repository uses the AWF workflow skills (also readable as `./awf docs <page>`): at the start of work, run `./awf resolve` for the paths you will change and read every returned topic; load applicable `awf-*` skills as work enters their scope, including `awf-completion` for every change to tracked files, even small fixes. When authoring Markdown under `docs/`, follow `./awf docs knowledge`.

## Repository rules

- Yesterfox's own code is AGPL-3.0-only. Files copied or adapted from Firefox's own files, such as CSS and SVGs, are MPL-2.0: keep their licence headers, and commit them only together with an MPL-2.0 licence file that covers them. The shipped `chrome/` folder is MPL-2.0 as a whole. What the project measures about a build, such as the lists under `reference/`, is project data, not a copy of Firefox's files.
- Pushing publishes. Never commit credentials, tokens, or machine-specific absolute paths.
- Development happens on the pushed branch `smoke-test`, where the three-system workflows run; pushing it needs no confirmation. `main` receives work only once it is stable.
- Measure with the pinned Firefox binary under test, never a system Firefox.
- Start every browser through `withBrowser` in `src/firefox/session.ts`. It holds the settings that keep a build's UI fixed, so that everything that looks at a running browser looks at the same one.
- Add a dependency only when code uses it; nobody upgrades dependencies by hand.
- A question marked "owner decides" in `docs/roadmap.md` is the owner's: ask them if they are present in the session. Otherwise open a GitHub issue for it and continue with work that does not depend on the answer.
- Record a new decision in `docs/decisions/`, a changed fact in the topic that states it, and a finished or newly found piece of work in `docs/roadmap.md`, in the same commit as the change.

## Commands

- `npm ci`: install the locked dependencies.
- `npm run check`: lint, type check, tests, and `./awf check`. Run it before every commit; CI runs the same gate.
- `npm run format`: apply formatting and safe lint fixes.
- `npm run verify:reference`: check the measuring instrument against the pinned Firefox 161.0 reference build, downloaded into `.cache/`. In default, compact, and dark states, two captures of Proton must be identical, Nova must differ from Proton in the known places listed in `src/verify/instrument.ts`, and Proton's elements and properties must be exactly those recorded under `reference/`. Reports go to `out/reference/`. The Reference workflow runs it on Linux, Windows, and macOS.
- `npm run verify:restore`: generate the restore from the pinned build's own stylesheets into `out/restore/chrome/` and check what it does to that build in the same three states. Firefox must load every declaration as written. The restore must change nothing on Proton and nothing that Nova had not changed. With it, every token must have Proton's value on every element, the known differences listed in `src/verify/restore.ts` must be put back, and so must everything else Nova changes, except on the elements listed there as not restored. The parts of the window listed in `src/generate/structure.ts` are left to Nova and must have Nova's tokens. Reports go to `out/restore/`; `derivation.json` lists what the generator could not carry over or left alone.
- `npm run verify:reference -- --update-reference`: record this system's element and property lists. Only do this for a deliberate change to what is captured, never to make a failing check pass. The Windows and macOS lists can only come from the Reference workflow's report artifacts (`elements.txt` and `properties.txt`).
- `./awf render && ./awf check`: refresh AWF's generated files and check them plus the `docs/` bundle.

TypeScript runs directly under Node (24 or later, current LTS in CI) with no build step, so use only erasable syntax: no enums, namespaces, or parameter properties. Import local modules with their `.ts` extension.

## References

- `README.md`: what the project is, for the public.
- `docs/roadmap.md`: what is built, what is next, and the open questions with who decides each.
- `docs/topics/`: current path-routed project knowledge, found with `./awf resolve`; `project.md` applies to every change and maps the pipeline.
- `docs/decisions/`: decision records with their rationale and evidence.
