---
type: Architecture Decision
title: Branches and merging
description: main is a protected trunk that always passes the checks on three systems; work happens on short-lived branches and reaches main through a pull request that an agent merges once it is green; governs where work is done, what may be merged, and who has to confirm what.
decision_status: active
status: stable
---

# Decision: branches and merging

In effect since 2026-11-29: `main` is protected, and the development branch used until then, `smoke-test`, was merged through the first pull request and retired.

The owner decided three things that day: the trunk with short-lived branches, that an agent merges without asking once the checks are green, and that the protection of `main` binds the owner's account too. What is marked "agent's choice" below was chosen by the agent that set this up; an agent may change such a choice in a piece of work of its own and records the reason here. Everything unmarked stands until the owner says otherwise.

## Context

- The Windows and macOS builds run only in the workflows ([automation](../topics/automation.md)). Work has to be on a pushed branch before anyone knows whether it is good.
- GitHub runs scheduled workflows and builds a Pages site from the default branch only. The scheduled runs against Beta and Nightly, the site, and an agent woken by a regression ([later targets](later-targets.md), [distribution](distribution.md)) all start from `main`.
- Nobody reviews by hand ([operating model](operating-model.md)), so whatever lets work into `main` has to be something a workflow can decide.
- Until this decision all work sat on one development branch. `main` was far behind it, held nothing that runs, and nothing said when work was stable enough to move there.

## Decision and rationale

- **`main` is the trunk.** It always holds the current work, and every merge into it has passed the checks on all three systems.
- **One short-lived branch per piece of work,** cut from current `main`. It is named after the work and deleted once merged (agent's choice).
- **Work reaches `main` only through a pull request.** It may be merged when all of these hold:
  - the gate and the Reference job on Linux, Windows, and macOS have passed for the branch's last commit;
  - the branch contains current `main`, so that what was measured is what `main` becomes;
  - an independent review has run where AWF calls for one, and its material findings are addressed. The pull request says which review ran, or that none was called for, so that an agent who finds it green can tell.
- **An agent merges without asking the owner** once that holds, and reads the Reference run of the merge on `main` afterwards. Pushing a branch other than `main` and opening its pull request need no confirmation either.
- **A release is not a merge.** Merging publishes nothing to the people who use the restore. A release is a tag, which triggers the build of the site ([distribution](distribution.md)). Creating a tag or publishing a release needs the owner's confirmation.
- **Merge with a merge commit** (agent's choice). The commits of a branch keep their messages, and each commit on `main`'s first-parent line (`git log --first-parent main`) is a state that was measured on three systems. The repository allows no other merge method.
- **A green run after a failed job counts only once the failure is explained** (agent's choice). A job that failed before a push cancelled its run is a failed job too ([automation](../topics/automation.md)). Read the failed job's report first. If the change caused the failure, fix the change. If it did not, something in the check or in what it measures is not repeatable, and that is a defect: fix it, or record it in the roadmap as an open one. Runs made to find the cause are fine, since Windows and macOS can only be looked at by pushing; what is ruled out is merging on a later green run while the earlier failure is unexplained. Only a failure that is not a result of the checks, such as a lost runner or a failed download or upload, may simply be run again once its log is read. Since an agent merges on green alone, a check that sometimes fails would otherwise teach agents to run it until it passes.
- **GitHub enforces this on `main`,** for the owner's account too, because agents act with it. The settings are listed in [automation](../topics/automation.md). Changing them, or the repository's merge settings, needs the owner's confirmation.

## Consequences

- Every change waits for the Reference run, also one that touches only docs. How long it takes is in [measurement](../topics/measurement.md).
- Two branches open at once cannot both be measured against the same `main`: after the first is merged, the second has to take `main` in and be measured again. There is no merge queue.
- The Reference workflow runs on pushes to the repository only, so a pull request from a fork gets the gate and cannot be merged as it is. Whether and how outside contributions are taken in is not decided ([roadmap](../roadmap.md)).

## Related decisions

The [operating model](operating-model.md) says who decides what, and names this record for where work lands.

## Material alternatives

- **A permanent development branch beside `main`,** with `main` moving only at releases. The scheduled runs and the site would then work from a `main` that lags behind, and promoting the branch would do nothing that a release tag does not do.
- **Pushing to `main` directly.** A change would then reach `main` before Windows and macOS have measured it.
- **Squash or rebase merges.** Squashing drops the messages of a branch's commits, which carry why each unit was done. Rebasing puts commits on `main` that were not measured in the place they end up in.
