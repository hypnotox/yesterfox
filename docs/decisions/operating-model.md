---
type: Architecture Decision
title: Operating model
description: The project is public and fully agent-managed, the owner decides only what is marked as theirs, work reaches main only once stable, and the repository follows the AWF workflow; governs who decides, where work lands, and where knowledge is recorded.
decision_status: active
status: stable
---

# Decision: operating model

Decided by the owner on 2026-11-28 and in effect. AWF was adopted on 2026-11-29.

## Decision and rationale

- **Agent-managed.** The owner does not use the output and does not maintain the project by hand. Agents implement, review, merge, and release; the owner steps in only when they notice a problem.
- **Verification carries the project.** Users report problems through GitHub issues, and nobody on the owner's side uses the result daily, so automated verification is the main defence against regressions ([verification by measurement](measured-verification.md)).
- **The repository is public.** Pushing publishes. The owner said on 2026-11-29 that pushing a development branch needs no confirmation; nothing has been said yet about merging into `main`.
- **Questions marked "owner decides"** in the [roadmap](../roadmap.md): ask the owner directly if they are present in the session. Otherwise open a GitHub issue for the question and continue with work that does not depend on the answer.
- **Branches.** `main` receives work only once it is stable. Until then development happens on a pushed branch, where the three-system workflows run. The branch so far is `smoke-test`. What counts as stable enough for `main` has not been said.
- **Repository workflow.** The project uses the owner's AWF workflow tool, adopted on the owner's word on 2026-11-29 once their planned changes to it had been released (v0.64.0): current knowledge is in `docs/topics/`, decisions in `docs/decisions/`, and what is next and still open in `docs/roadmap.md`. These replaced the single brief `handoff.md`; its last version, with every measurement as first recorded, is `git show 666f706:handoff.md`.

## Open

Guards on unattended merges are only partly built, and until the owner requires the checks on `main` a failing run blocks nothing; see the [roadmap](../roadmap.md).
