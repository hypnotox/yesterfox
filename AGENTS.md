# Agent guide

Yesterfox generates and verifies a `userChrome` restore of the previous Firefox look ("Proton") for current Firefox ("Nova"). Its first release, v0.1.0, is published at https://hypnotox.github.io/yesterfox/. The project is public and agent-managed: agents implement, review, merge, and release, and the owner steps in only on problems. Own the project's ongoing correctness as well as the change at hand; automated verification is its main defence, because nobody uses the result daily.

This repository uses the AWF workflow skills (or `./awf docs <page>` when native skills are unavailable): at the start of work, run `./awf resolve` for the paths you work on and read every returned topic; load applicable `awf-*` skills as work enters their scope—including `awf-completion` for every change to tracked files, even small fixes. When authoring Markdown under `docs/`, follow `./awf docs knowledge`.

## Repository rules

- Yesterfox's own code is AGPL-3.0-only. Files copied or adapted from Firefox's own files, such as CSS and SVGs, are MPL-2.0: keep their licence headers, and commit them only together with an MPL-2.0 licence file that covers them. The shipped `chrome/` folder is MPL-2.0 as a whole. What the project measures about a build, such as the lists under `reference/`, is project data, not a copy of Firefox's files.
- Pushing publishes. Never commit credentials, tokens, or machine-specific absolute paths.
- `main` is the trunk and is protected. Do each piece of work on a short-lived branch cut from current `main` and bring it in through a pull request ([branches and merging](docs/decisions/branching.md)). Pushing any branch other than `main`, and opening its pull request, need no confirmation from the owner. Merging needs none either once the gate and the Reference job on all three systems have passed for the branch's last commit, the branch contains current `main`, and any independent review AWF calls for has run and its material findings are addressed; say in the pull request which review ran, or that none was called for. After merging, read the Reference run of the merge on `main`. Creating a tag, publishing a release, and changing the protection of `main` or the repository's merge settings need the owner's confirmation.
- The Windows and macOS builds run only in the workflows, so a change to the generator or a check is verified by pushing it and reading the Reference run. Read a failed job's report first, also when its run says `cancelled`. Runs made to investigate a failure are fine, but a green run counts for merging only once the failure is explained: fixed if the change caused it, otherwise fixed or recorded in the roadmap as an open defect. Only a failure that is not a result of the checks, such as a lost runner or a failed download or upload, may simply be run again once its log is read.
- Measure with the pinned Firefox binary under test, never a system Firefox.
- Start every browser through `withBrowser` in `src/firefox/session.ts`. It holds the settings that keep a build's UI fixed, so that everything that looks at a running browser looks at the same one.
- Add a dependency only when code uses it; nobody upgrades dependencies by hand.
- A question marked "owner decides" in `docs/roadmap.md`, and anything else that needs the owner's confirmation, is the owner's: ask them if they are present in the session. Otherwise open a GitHub issue for it and continue with work that does not depend on the answer.
- Before replacing a consequential decision recorded as agreed with or made by the owner, also when its premise proves false, show them what was found and the replacement, and wait for their answer before building on it ([operating model](docs/decisions/operating-model.md)). That merging needs no confirmation does not cover this.
- Record a new decision in `docs/decisions/`, a changed fact in the topic that states it, and a finished or newly found piece of work in `docs/roadmap.md`, in the same commit as the change.

## Commands

- `npm ci`: install the locked dependencies.
- `npm run check`: lint, type check, tests, and `./awf check`. Run it before every commit; CI runs the same gate.
- `npm run format`: apply formatting and safe lint fixes.
- `npm run verify:reference`: check the measuring instrument against the pinned Firefox 161.0 reference build, downloaded into `.cache/`. Reports go to `out/reference/`. What it requires is in `docs/topics/measurement.md`.
- `npm run verify:restore -- --target <version>`: generate the restore for one pinned target, such as 162.0 (the targets are `TARGETS` in `src/firefox/pins.ts`), from both pinned builds' stylesheets into `out/restore/target-<version>/chrome/`, and check it on the target against Proton and on the reference build. Reports go to that folder. Without `--target` it checks every target in turn. What it requires is in `docs/topics/restore-check.md`.
- `npm run site -- --from <folder>`: build the site into `out/site/` from the artifacts of one Reference run, as `gh run download <run id> -D <folder>` writes them; open `out/site/index.html` to look at it. What it checks is in `docs/topics/publication.md`.
- `npm run verify:reference -- --update-reference`: record this system's element, property, and SVG file lists. Only do this for a deliberate change to what is captured, never to make a failing check pass. The Windows and macOS lists can only come from the Reference workflow's report artifacts (`elements.txt`, `properties.txt`, and `icons.txt`).
- `gh run watch <run id>` and `gh run download <run id>`: follow the Reference workflow for a pushed commit and fetch each system's reports; it runs both `verify` commands on Linux, Windows, and macOS.
- `gh pr create --base main --fill`, `gh pr checks --watch`, and `gh pr merge --merge`: open the pull request for a branch, follow its checks, and merge it with a merge commit; the repository deletes the merged branch.
- `./awf render && ./awf check`: refresh AWF's generated files and check them plus the `docs/` bundle.

TypeScript runs directly under Node (24 or later, current LTS in CI) with no build step, so use only erasable syntax: no enums, namespaces, or parameter properties. Import local modules with their `.ts` extension.

## References

- `README.md`: what the project is, for the public.
- `docs/roadmap.md`: what is built, what is next, and the open questions with who decides each.
- `docs/topics/`: current path-routed project knowledge, found with `./awf resolve`; `project.md` applies to every change and maps the pipeline.
- `docs/decisions/`: decision records with their rationale and evidence.
