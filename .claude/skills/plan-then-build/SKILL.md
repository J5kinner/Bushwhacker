---
name: plan-then-build
description: Use when starting any feature, bug, or change in HomeSync that touches more than one file, or is otherwise non-trivial, before writing code.
---

# Plan, then build

## Overview

The personal-scale delivery workflow for HomeSync:
**intent → plan → confirm → branch → build → verify → PR.**
Planning and code land in the *same* PR — this is a two-person project, not a company harness.
The one rule that is not negotiable: a plan and a confirmation come **before** code.

## When to use

- Any change touching more than one file.
- Any new feature, schema change, or dependency.
- Any bug whose fix is not a one-line, obvious edit.

Skip only for genuinely trivial, single-file edits (a typo, a copy tweak).

## Workflow

1. **Capture intent.** Before planning anything, write `docs/changes/<YYYY-MM-DD-slug>/intent.md`
   from [the template](../../../docs/changes/TEMPLATE-intent.md): the problem as it is actually
   experienced, the outcome wanted, the constraints, and what is out of scope.
   Write it in household language — no table names, no framework names. Confirm it with the user
   before moving on; an intent you wrote and approved yourself records nothing.
   Skip only for a genuinely trivial edit.
2. **Plan.** Print a short, bulleted implementation plan: what files change, what the data/UI
   change is, and what you will verify. Keep it to the request — no speculative scope.
   For anything with real design content, write it up as `spec.md` and `plan.md` in the same
   folder, so the chain is readable later.
3. **Forecast review load.** Judge how hard the change will be to review: how many files, how much
   new complexity, how scattered across the codebase. If it looks heavy on any of those — scattered
   especially — split it into multiple PRs landed in dependency order and say so in the plan.
   ([ADR 0002](../../../docs/decisions/0002-reviewer-cognitive-load-index.md) is the reasoning
   behind those three channels. It is a plan-time judgement, not a score to compute: its inputs
   come from a diff that does not exist yet.)
4. **Grill if non-obvious.** If the plan has open questions or unexamined assumptions, run
   [`grill-my-plan`](../grill-my-plan/SKILL.md) first and record any real decision as an ADR.
   If grilling changes what is actually wanted, update `intent.md` — do not let the plan quietly
   diverge from it.
5. **Confirm.** Wait for the user's go-ahead on the plan before writing code.
6. **Branch.** Work on a task-named branch (e.g. `feat/shopping-categories`, `fix/…`, `chore/…`), never on `main`.
7. **Build.** Implement to the plan. Server Actions for mutations; mobile-first Tailwind;
   optimistic UI for the shopping and chore lists (see [practices](../../../docs/practices.md)).
8. **Verify.** `pnpm run build` (which type-checks), `pnpm run lint`, `pnpm test`, and confirm DB
   queries succeed. Paste the output — no success claims without evidence.
9. **PR.** Open a PR with [`pr-description`](../pr-description/SKILL.md) and open the Vercel
   preview on a phone to confirm the mobile flow.
10. **Review.** Run [`review-before-merge`](../review-before-merge/SKILL.md) in a fresh context
   before trusting the PR: it reads the finished diff, runs the security pass, states the final
   [RCLI](../../../docs/decisions/0002-reviewer-cognitive-load-index.md) score and its channel
   breakdown, and says what still needs a human to look at.
11. **Human merge gate.** No self-merge. The RCLI score and the reviewer's findings are
   presented to the human, who makes the call — merge, merge after fixing the listed blockers,
   or split the PR if the score is in the high band or the hard-split override applies. See
   [ADR 0015](../../../docs/decisions/0015-agent-code-review.md).

If scope grows mid-change, go back to step 2 and re-plan rather than carrying on.
If the *goal* changes, go back to step 1 and rewrite the intent.
