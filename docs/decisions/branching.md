---
type: Architecture Decision
title: Branches and merging
description: main is a protected trunk that always passes the checks on three systems; work happens on short-lived branches and reaches main through a pull request that an agent merges once it is green; governs where work is done, what may be merged, and who has to confirm what.
decision_status: active
status: stable
---

# Decision: branches and merging

Decided by the owner on 2026-11-29 and in effect since then: `main` is protected, and the development branch used until then, `smoke-test`, was merged through the first pull request and retired.

## Context

- The Windows and macOS builds run only in the workflows ([automation](../topics/automation.md)). Work has to be on a pushed branch before anyone knows whether it is good.
- GitHub runs scheduled workflows and builds a Pages site from the default branch only. The scheduled runs against Beta and Nightly, the site, and an agent woken by a regression ([later targets](later-targets.md), [distribution](distribution.md)) all start from `main`.
- Nobody reviews by hand ([operating model](operating-model.md)), so whatever lets work into `main` has to be something a workflow can decide.
- Until this decision all work sat on one development branch. `main` was 36 commits behind it, held nothing that runs, and nothing said when work was stable enough to move there.

## Decision and rationale

- **`main` is the trunk.** It always holds the current work, and every merge into it has passed the checks on all three systems.
- **One short-lived branch per piece of work,** cut from current `main`, named after the work, and deleted once merged. Pushing it needs no confirmation from the owner.
- **Work reaches `main` only through a pull request.** It may be merged when all of these hold:
  - the gate and the Reference job on Linux, Windows, and macOS have passed for the branch's last commit;
  - the branch contains current `main`, so that what was measured is what `main` becomes;
  - an independent review has run where AWF calls for one, and its material findings are addressed.
- **An agent merges without asking the owner** once that holds. The owner granted this on 2026-11-29.
- **A release is not a merge.** Merging publishes nothing to the people who use the restore. Tagging or publishing a release needs the owner's confirmation; what a release consists of is settled when the site is built ([roadmap](../roadmap.md)).
- **Merge with a merge commit.** The commits of a branch keep their messages, and each commit on `main`'s first-parent line (`git log --first-parent main`) is a state that was measured on three systems. The repository allows no other merge method.
- **A failed job is read, never re-run to get it green.** A check that fails on something the change did not touch is a defect of the check: fix it, or record it in the roadmap, before the job is run again. Since an agent merges on green alone, a check that sometimes fails would otherwise teach agents to run it until it passes.
- **GitHub enforces this on `main`,** for the owner's account too, because agents act with it: a pull request is required, the four checks are required and must come from GitHub Actions, the branch must be up to date, and `main` can be neither force-pushed nor deleted. The settings are listed in [automation](../topics/automation.md).

## Consequences

- Every change waits for the Reference run, about ten minutes, also one that touches only docs.
- Two branches open at once cannot both be measured against the same `main`: after the first is merged, the second has to take `main` in and be measured again. There is no merge queue.
- The Reference workflow runs on pushes to the repository only. A pull request from a fork gets the gate and cannot be merged as it is; an agent that wants it reads its commits and pushes them to a branch of the repository, where they are measured.
- A required check is named after its job and runner (`reference (macos-15)`), so changing a runner means changing the protection in the same piece of work.

## Related decisions

The [operating model](operating-model.md) says who decides what, and names this record for where work lands.

## Material alternatives

- **A permanent development branch beside `main`,** with `main` moving only at releases. The scheduled runs and the site would then work from a `main` that lags behind, and promoting the branch would do nothing that a release tag does not do.
- **Pushing to `main` directly.** A change would then reach `main` before Windows and macOS have measured it.
- **Squash or rebase merges.** Squashing drops the messages of a branch's commits, which carry why each unit was done. Rebasing puts commits on `main` that were not measured in the place they end up in.
