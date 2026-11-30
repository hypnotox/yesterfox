---
type: Architecture Decision
title: Operating model
description: The project is public and fully agent-managed, the owner decides what is marked as theirs and is asked before a consequential decision of theirs is replaced, and the repository follows the AWF workflow; governs who decides and where knowledge is recorded.
decision_status: active
status: stable
---

# Decision: operating model

Decided by the owner on 2026-11-28 and in effect. AWF was adopted on 2026-11-29.

## Decision and rationale

- **Agent-managed.** The owner does not use the output and does not maintain the project by hand. Agents implement, review, merge, and release; the owner steps in only when they notice a problem.
- **Verification carries the project.** Users report problems through GitHub issues, and nobody on the owner's side uses the result daily, so automated verification is the main defence against regressions ([verification by measurement](measured-verification.md)).
- **Ask before replacing a consequential decision the owner agreed to** (owner, 2026-11-30). When such a decision turns out to rest on a false premise, show them what was found and the proposed replacement, and wait for their answer before building on it. A decision is consequential if replacing it changes what users get, or what later work rests on (agent's reading). Finding out and trying things need no answer. The occasion was the icons: an agent replaced the agreed way of restoring them and told the owner afterwards.
- **The repository is public.** Pushing publishes.
- **Questions marked "owner decides"** in the [roadmap](../roadmap.md): ask the owner directly if they are present in the session. Otherwise open a GitHub issue for the question and continue with work that does not depend on the answer.
- **Branches.** Where work is done, what may be merged into `main`, and which of that an agent does without the owner's confirmation is in [branches and merging](branching.md).
- **Repository workflow.** The project uses the owner's AWF workflow tool, adopted on the owner's word on 2026-11-29 once their planned changes to it had been released (v0.64.0): current knowledge is in `docs/topics/`, decisions in `docs/decisions/`, and what is next and still open in `docs/roadmap.md`. These replaced the single brief `handoff.md`; its last version, with every measurement as first recorded, is `git show 666f706:handoff.md`.

## Open

Guards on unattended merges are only partly built: `main` requires the checks, but nothing yet stops a change from quietly rewriting what the checks compare against; see the [roadmap](../roadmap.md).
