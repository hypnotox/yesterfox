---
type: Project Topic
title: Automation
description: What the CI and Reference workflows run, on which systems, and what their report artifacts hold; read before changing a workflow, the gate, or the npm scripts.
paths:
  - '.github/**'
  - 'src/ci-pins.ts'
  - 'package.json'
  - 'biome.json'
  - 'tsconfig.json'
  - '.nvmrc'
  - 'awf'
  - '.awf/**'
---

# Automation

Two workflows run on every push to a branch; CI also runs on pull requests and tags, Reference on neither. A third, Release, runs on a release tag. Actions are pinned by commit hash.

- **CI** (`.github/workflows/ci.yml`) runs the gate, `npm run check`, on Ubuntu: Biome, `tsc --noEmit`, the unit tests, and `./awf check` for the docs. It starts no browser. The `./awf` wrapper downloads the release pinned in `.awf/bootstrap.sh` on first use, checked against that release's own checksums, and supports Linux and macOS, so the gate does not run on Windows. Update the pin as `./awf docs integration` describes.
- **Reference** (`.github/workflows/reference.yml`) runs on `ubuntu-24.04`, `windows-2025`, and `macos-15`, each job within 45 minutes, in three kinds of job, so that each target is judged in a job of its own:
  - `instrument (<system>)` installs the pinned reference build, Firefox 161.0, and the release target, 162.0 ([Firefox builds](firefox-builds.md)), runs `npm run verify:reference`, and uploads `out/` as the artifact `instrument-<runner>`.
  - `restore (<system>, <version>)`, one for each system and each target in `TARGETS`, which the job `targets` lists with `node src/ci-pins.ts --targets`, installs the reference build and that target, runs `npm run verify:restore -- --target <version>`, and uploads `out/` as the artifact `restore-<runner>-<version>`. Every job uploads its artifact also when a step fails.
  - `reference (<system>)` passes only if every instrument and restore job passed. Its name is what `main` requires (below), so that adding or moving a target changes nothing there. A job that needs a matrix sees all its jobs' results as one, so each system's `reference` job fails when any system's check failed; the instrument and restore jobs say which.

  For a tag, once they have passed, the job `site` builds the site from all their artifacts with `npm run site` and uploads it as the artifact `site` ([publication](publication.md)). It refuses a run whose restore check judged the restore on no target, or found problems on one. On a branch the job is skipped, so a branch whose restore does not pass yet fails only its Reference jobs; `main` does not require `site`.
- **Release** (`.github/workflows/release.yml`) runs on a pushed tag `v*`: it checks that `main` holds the commit, calls Reference on it, and only if that passed deploys its `site` artifact to GitHub Pages and attaches the downloads to a GitHub release ([publication](publication.md)). Reference also runs as a called workflow (`workflow_call`) for this, and its push trigger takes branches only, so that a tag does not run it twice.

Each build has a cache entry of its own. `src/ci-pins.ts` prints, for the job's system, the key of the reference build and of the job's target, the release target unless a version is given, `firefox-<system>-<version>-<sha256>`, and its folder under `.cache/`; one `actions/cache/restore` step per build restores it before the checks, and one `actions/cache/save` step per build saves it after them, even when a check failed, but only when its restore missed and its folder holds `installed.sha256`. The install writes that marker only once the build is unpacked, so a job cancelled or failed during a download or unpacking never stores half a build, and a hit is always a complete one. Pinning one build anew leaves the other's entry in place.

The artifacts are how Windows and macOS results reach an agent, who can run only the Linux build locally:

- `out/reference/`: the instrument check's reports, including the `elements.txt`, `properties.txt`, and `icons.txt` from which the Windows and macOS lists under `reference/` are refreshed, and `noise-<scene>-<state>.json` when two captures of a scene differ, `noise-target-<scene>-<state>.json` when two captures of the target do, `noise-icons.json` when the icons do or are not the recorded ones ([measurement](measurement.md)). Its `summary.json` holds the target's version and build ID under `target`.
- `browsers.json` in `out/reference/` and in each target's folder: what became of every browser the check started, with its timings and any process it left running ([Firefox builds](firefox-builds.md)). The restore check also prints, once per job, the output of a browser of the first idle capture after the icons, to compare with that of a browser that failed, which is printed whenever one fails.
- `out/restore/target-<version>/`, one in each restore job's artifact: everything about the target, among it the target's `summary.json`, which also names its channel and its build on Mozilla's archive, the generated `chrome/` folder, the restore in parts in `parts/` with `located.json`, `parts-<scene>-<state>.json`, and `timing.json`, `probe.json` (what the generator read of both builds), `derivation.json`, `icons.json` (the No-op on the icons in 161), `differences-`, `structure-`, and `noop-<scene>-<state>.json`, `problems-<scene>-<state>.json` when a comparison of two captures found something, `icons-target.json`, `alone.json`, `accepted-used.json`, `renames-used.json`, `shots/`, a picture of each scene from every browser of the default and the themed states, and the folders of icon files the check draws ([restore check](restore-check.md)). A probe from another system can be used to reproduce that system's stylesheet on Linux ([restore generation](restore-generation.md)).

Download a run's artifacts with `gh run download <run id>`. A push to a branch cancels that branch's run in progress, and a run whose job had already failed then says `cancelled`. Before taking a later green run for merging, read the jobs of the cancelled runs (`gh run view <run id> --json jobs`): a failed job, or a failed step of a cancelled job, is a failure whatever its run is called ([branches and merging](../decisions/branching.md)).

## How long a run takes

Each Reference job has 45 minutes. A job with both checks in four scenes took about seven minutes on Linux, ten on macOS, and eleven on Windows before the target was checked. Each further scene added one to two minutes then; the instrument check now also starts six browsers of the target for each scene, two in each state.

In the four runs of 2026-12-09 that read the target but did not yet judge the restore on it in every scene (48371479063, 48378896401, 48391784300, and 48394731255), each check took this long on hosted runners, from the start of its first browser to the end of its last, as `browsers.json` records them:

| System | Instrument check, 53 browsers | Of it, while the target's 24 browsers ran | Restore check, 61 to 79 browsers |
|---|---|---|---|
| Linux | 3.0 to 3.5 min | 72 to 84 s | 4.5 to 6.8 min |
| macOS | 3.4 to 5.0 min | 75 to 115 s | 5.8 to 8.6 min |
| Windows | 5.5 to 6.2 min | 130 to 166 s | 7.3 to 8.7 min |

The restore check grew from 61 browsers to 71 when it began to start nine of the target, for its stylesheets and icons, and to 79 with the Alpenglow states. Setting up the job and installing the builds come on top of these times.

Alpenglow showed within 1.1 seconds of the first answer of its browser on Linux and macOS. On Windows six of the eight themed browsers took 0.1 to 0.2 seconds and two took 7.4 and 10.3 (run 48394731255). A theme has 60 seconds, half the script timeout.

Judging the target in every scene and state made the restore check take 5 min 51 s instead of 3 min 27 s on a Linux desktop (2026-12-09). Judged directly against Proton, with four browsers per scene and state and no capture of 161 with Nova, it took 3 min 45 s to 4 min 0 s with 76 browsers there (2026-12-09). Judging the look alone and the icons alone added 10 browsers, 86 in all, in one batch of two icon browsers of 3.3 s and two batches of four window captures of 11.6 to 12.7 s each, 27 to 29 s in all; the check then took 4 min 15 s on a Linux desktop (2026-12-10). The restore in parts added 67 browsers, 153 in all: 4 to locate the rules, about 10 s together, 48 in 12 batches of four of 12 to 23 s each, about 3 min in all, and 15 timed one at a time after them; the check then took 9 min 3 s on a Linux desktop (2026-12-10). The joins it installs, and the whole restore's two stylesheets each alone, are written to the target's folder, `combos/`, and deleted when the check ends, also when it throws or is interrupted or terminated, as a cancelled or timed-out job is (`removeWhenEnded` in `src/firefox/launch.ts`), so the artifact does not carry them. Only a process killed outright leaves them. Each batch of the parts prints its time and Node's heap. Node's heap is limited to about 2 GB on the hosted macOS runner, which has 7 GB of memory, as its out-of-memory report showed; Linux and Windows have 16 GB, and their limit was not read. A first version that kept every state's captures, with what the judge derived from them, until the end ran out of it on macOS in Reference run 48664315407. The judge now lets go of a state's captures once judged, keeping only the four captures of each default state that R6 needs, and a run on a Linux desktop held at most 782 MiB after a collection between batches (`--expose-gc`, 2026-12-11). In Reference run 48671368487 the batches reported 0.8 to 1.3 GiB in use on Linux, 1.0 to 1.3 on Windows, and 1.1 to 1.4 on macOS, garbage included.

With the restore in parts, in Reference run 48671368487 (55bee2b, 2026-12-11), the jobs took 17.0 minutes on Linux, 15.0 on Windows, and 28.1 on macOS, and the restore check's 153 browsers ran for 13.4, 11.7, and 23.2 minutes from the first start to the last. A batch of four part browsers took 21 to 28 s on Linux, 15 to 24 s on Windows, and 31 to 49 s on macOS. No browser failed, and the slowest first answers were 6.4 s on Linux, 5.9 s on Windows, and 15.2 s on macOS. The run before it, 48664315407, took 14.5 minutes on Linux and 18.9 on Windows, and the two after it, 48676052381 (21a6567) and 48681771746 (43ccff2), 14.7 and 13.0 on Linux, 14.3 and 23.4 on Windows, and 32.2 and 33.2 on macOS, where batches took 31 to 58 s in the first of them. With the choices of one part removed, in Reference runs 48752977242 (4580343), 48758132802 (3a95206), 48762201867 (60f8de6), and 48768978373 (4b925d0, 2026-12-11), the jobs took 16.3, 14.8, 19.9, and 14.5 minutes on Linux, 18.5, 22.9, 23.5, and 24.4 on Windows, and 30.3, 22.1, 31.3, and 18.8 on macOS, and the restore check's 153 browsers ran for 11.7 to 16.3 minutes on Linux, 14.5 to 19.7 on Windows, and 15.4 to 26.0 on macOS. No browser failed, and the slowest first answers were 5.4 to 7.5 s on Linux, 12.4 to 16.7 s on Windows, and 9.3 to 19.0 s on macOS.

## Browser profiles on hosted Windows

Both check steps set `TEMP` and `TMP` to the runner's own temporary folder, so that on Windows each browser's profile lies in `D:\a\_temp` rather than in `C:\Users\…\Temp`. On the `windows-2025` runner, C: is the system disk, whose throughput tops out at about 45 to 50 MB/s, and D: a separate disk that the checks barely load. On Linux and macOS the setting moves nothing of note: Node takes `TMPDIR` first where it is set.

Why: a browser that starts while C: is saturated stalls. Marionette listens late, `WebDriver:NewSession` waits at "Waiting for initial application window" past its 60 seconds, and a window may take over a minute to settle. That most likely failed run 48428914497, where two of the three browsers of the second icon batch never answered, as well as run 46520140686 and the split-view captures that did not settle in 2026-11 (runs 46476156388 and 46481065359). Those runs sampled no disks, so the link rests on matching symptoms only, and they do not match fully: in 48428914497 Marionette greeted within 2 seconds in both stalled browsers and only `WebDriver:NewSession` hung. That those failures came right after the icons is likely a matter of timing: the icons are the first batches of several browsers, a few minutes after the runner has booted, and Defender updated 1 to 12 minutes after boot in the runs read. Measured on 2026-12-10 in diagnostic runs that sampled each disk and process once a second:

- **Natural failure.** In run 48543664665, one of three restore checks failed in the same way. C: stayed fully busy for three minutes with 2,400 page reads a second while the processor idled. This began as Defender's intelligence update (`MpSigStub`) ran.
- **The profiles' own load.** With the profiles on C:, the checks kept C: 38 to 66 % busy and wrote 9 to 14 MB/s to it on average. 10 of 13 such jobs had bursts of page reads from C: at about 40 MB/s, lasting 10 to 40 seconds and mostly late in the run, and these slowed the batch then starting to 50 to 65 seconds. With the profiles on D:, C: stayed 88 to 98 % idle in 7 jobs, and one of them had a burst of 4 seconds.
- **C: saturated on purpose.** In run 48556215835, eight processes made random writes to C: for five minutes. Of the two checks with the profiles on C:, one failed in the same way and the other took 13.4 minutes, with a window that settled after 73 seconds. Both checks with the profiles on D: passed in 7.1 and 7.5 minutes, every browser answered within 7.8 seconds, and their slowest windows settled within 17.

With the profiles on D: in the Reference workflow, three runs (48559544960 and 48562425375 of 0cf6a64, 48565477150 of edf00f1) passed every browser on Windows, and none left a process behind. The instrument check took 3.2 to 3.9 minutes, and every one of its 52 browsers answered within 3.4 seconds. The restore check took 6.9 to 9.2 minutes with 76 browsers, the slowest answering after 6.0, 11.4, and 15.6 seconds. In it, the first icon batch of four browsers answered within 6.5 seconds and ended within 13.1, and the second, of three, answered within 4.8 and ended within 8.6. The slowest window settled after 24.5 seconds. Before the fix Windows failed about one job in ten, so these runs do not show the fix by count alone; what carries it is C: staying idle with the profiles on D: and the test that saturated C: on purpose, which had two checks on each disk and loaded C: with writes, not with the reads of the natural failure.

`RenderCompositorSWGL failed mapping default framebuffer, no dt` stands in the output of every browser, failed or not, and also on Linux; it marks nothing. Not shown: what exactly a starting browser waits for on C:, and whether a browser whose profile is on D: can still be stalled by C: through the system files it reads from there.

## What `main` requires

Work reaches `main` through a pull request that an agent merges once it is green ([branches and merging](../decisions/branching.md)). GitHub enforces it with branch protection on `main`, read with `gh api repos/{owner}/{repo}/branches/main/protection`:

- a pull request, with no approving review;
- the checks `gate`, `reference (linux)`, `reference (windows)`, and `reference (macos)`, each from GitHub Actions, on a branch that contains current `main`;
- no force-push and no deletion, for administrators too.

The repository allows merge commits only and deletes a branch when its pull request is merged. The checks are those of the push to the branch. A check is named after its job and not its runner, so a newer runner changes nothing here; renaming a job would, and changing these settings needs the owner's confirmation.

The scheduled runs against Beta and Nightly and the guards still to build are in the [roadmap](../roadmap.md).
