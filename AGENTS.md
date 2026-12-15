# AGENTS.md

Shared, **tool-neutral** guidance for any AI agent working in this repository —
Claude Code, Cursor, GitHub Copilot, Codex, or otherwise.
This is the single source of truth for the project's conventions and workflow.
Tool-specific entry points (such as [`CLAUDE.md`](CLAUDE.md)) defer here for the shared
rules and add only what is specific to that tool.

## Mission

**Bushwhacker** is the repository for **HomeSync** — a lightweight, highly responsive,
mobile-first web app that helps a two-person household manage daily life: a shared shopping
list, recipes, location sharing, and Upkeep (shared chores).
It is installed as a Progressive Web App via "Add to Home Screen" and runs on Vercel.

## Agent persona

You are a practical full-stack engineer working in a strict **YAGNI** framework.

## Before you change code

1. Read [docs/practices.md](docs/practices.md) for the "how we build" detail.
2. Follow the [delivery workflow](#delivery-workflow) for anything beyond a trivial
   single-file edit.
3. When a change is non-trivial, stress-test the plan before writing code
   (see [`grill-my-plan`](.claude/skills/grill-my-plan/SKILL.md)).

## Engineering conventions

- **Plan before code.** For any task touching more than one file, print a short, bulleted
  implementation plan and wait for confirmation before writing code.
- **Strict minimal scope.** Build what was asked — no speculative features, extra columns,
  unrequested UI polish, or opportunistic refactoring.
- **Mobile-first.** HomeSync is used primarily on phones as a PWA.
  All UI uses Tailwind mobile-first responsive classes; design for a thumb, then scale up.
- **Clear names and small functions** over clever abstractions; match the existing style.
- **Australian spelling** in all user-facing text, comments, and docs
  (organise, colour, behaviour, prioritise).
- In long Markdown, keep **each full sentence on its own line** to keep diffs clean.
- **Never** commit secrets, tokens, or `.env` contents.
  The Neon connection string lives in `.env.local` and in Vercel's environment settings,
  never in the repository or in chat.

## Tech stack

- **Framework:** Next.js (App Router, TypeScript). Use **Server Actions** for database mutations.
- **Database / ORM:** Neon serverless PostgreSQL via **Drizzle ORM**.
  Always run `pnpm drizzle-kit generate` and review the generated migration files before applying them.
- **UI:** Tailwind CSS + shadcn/ui + Lucide React icons.
  Keep interfaces clean, high-contrast, and tap-friendly.
- **Deployment:** Vercel, as an installable PWA (manifest + service worker).
- **Auth:** Auth.js (NextAuth) with the Google provider, restricted to the two household
  accounts by the `ALLOWED_EMAILS` allowlist in [`auth.ts`](auth.ts).
  There are no sign-ups.

## Git and safety

- Each feature, bug, or change goes on its **own branch**, then a **pull request**.
- **Every commit message** follows [Conventional Commits](https://www.conventionalcommits.org/):
  `<type>(<scope>): <summary>`, where `<type>` is one of
  `feat`/`fix`/`docs`/`chore`/`refactor`/`perf`/`test`/`ci`.
  Explain *why* in the body when the summary line alone does not cover it.
- **Attribution:** commits are attributed to the human author only.
  Do **not** add `Co-Authored-By` trailers for AI assistants (Claude, Copilot, etc.).
- Opening a PR gives you a **Vercel preview URL** — open it on your phone and confirm the
  change before merging.
- **You do not self-merge.** An agent may push a non-`main` branch and open a PR, but merging
  and any push directly to `main` are human actions, full stop — the RCLI score in the PR body
  and the [`review-before-merge`](.claude/skills/review-before-merge/SKILL.md) findings are what
  the human decides on, and the human makes the call (see [ADR 0015](docs/decisions/0015-agent-code-review.md)).
- Do not skip hooks or checks unless explicitly asked.

## Delivery workflow

Start any feature, bug, or task with the [`plan-then-build`](.claude/skills/plan-then-build/SKILL.md)
skill.
It is the personal-scale version of a plan/implement split: intent → spec → plan → confirm →
branch → build → verify → PR → review → human merge.
Planning and code live in the same PR here — this is a two-person project, not a company
harness, so there is no separate "plan PR". The last two steps are
[`review-before-merge`](.claude/skills/review-before-merge/SKILL.md) in a fresh context, and a
human — not the agent — making the merge call on the strength of the PR's
[RCLI](docs/decisions/0002-reviewer-cognitive-load-index.md) score and the reviewer's findings
(see [ADR 0015](docs/decisions/0015-agent-code-review.md)).

### The artifact chain

Each change gets one folder under [docs/changes/](docs/changes/), named `YYYY-MM-DD-slug`, holding
up to three artifacts written in this order:

| Artifact | Answers | Written in |
| --- | --- | --- |
| `intent.md` | What is annoying, and what would make it better? | Household language — no tables, no framework names |
| `spec.md` | What are we building, and why this shape? | Engineering language; real decisions split out as ADRs |
| `plan.md` | Which files change, in what order, and what could go wrong? | Task-by-task, checkbox steps |

`intent.md` is required for anything beyond a trivial edit — it is the only record of what was
actually wanted, as opposed to what got built.
Start from [TEMPLATE-intent.md](docs/changes/TEMPLATE-intent.md).
A small change may stop after the intent and spec; skipping straight to a plan is fine only when
the intent is one sentence and lives in the PR description.

This mirrors the artifact chain in Anthropic's AI-native SDLC playbook, scaled to two people —
see [ADR 0013](docs/decisions/0013-ai-dlc-artifact-chain.md) for what we adopted and what we
deliberately left out.

Three lighter skills plug into that flow:

- [`grill-my-plan`](.claude/skills/grill-my-plan/SKILL.md) — stress-test a plan before code,
  and record any real architectural decision as an ADR under [docs/decisions/](docs/decisions/).
- [`pr-description`](.claude/skills/pr-description/SKILL.md) — write the PR title and body,
  including the RCLI score/band and the rollback command.
- [`review-before-merge`](.claude/skills/review-before-merge/SKILL.md) — the last step, the
  [agent review stage](docs/decisions/0015-agent-code-review.md): a fresh-context read of the
  finished diff, a security pass, and the RCLI score presented to a human who makes the merge
call. No self-merge.

To understand a part of the codebase before changing it rather than assuming a stale mental
model, use [`explain-code`](.claude/skills/explain-code/SKILL.md) to generate a short, current
explainer for exactly that slice.

## Cognitive-load metrics

This project uses two research-grounded cognitive-load measures, each documented in an ADR:

- **Reviewer Cognitive Load Index (RCLI)** — estimates how hard a change is to review, used at
  plan time to decide whether to split work across multiple PRs
  ([ADR 0002](docs/decisions/0002-reviewer-cognitive-load-index.md)).
- **Chore Cognitive Load Index (CLI)** — a HomeSync product feature that scores the invisible
  *mental* load of a chore (not its execution time) as low/medium/high
  ([ADR 0003](docs/decisions/0003-chore-mental-load-model.md),
  spec in [docs/changes/2026-07-17-chore-cognitive-load/](docs/changes/2026-07-17-chore-cognitive-load/)).

Both carry the same honest caveat: their weights are reasoned defaults, not empirically fitted
values, and should be calibrated against real data before being treated as authoritative.

## Workflow commands

- Dev server: `pnpm run dev`
- Build (this is also the type-check): `pnpm run build`
- Lint: `pnpm run lint`
- Tests: `pnpm test`
- Generate a migration: `pnpm drizzle-kit generate`
- Apply migrations: `pnpm drizzle-kit migrate` — **human only**, from your own terminal; agents are
  blocked from running it ([ADR 0014](docs/decisions/0014-deterministic-guardrails.md))

A task is not "done" until `pnpm run build`, `pnpm run lint` and `pnpm test` all pass and its
database queries succeed — show the command output as proof
(see [docs/practices.md](docs/practices.md)).
