# AI harness fixes — intent

- **Date:** 2026-12-15
- **Status:** approved

## Problem

The instructions our coding assistant follows have started contradicting each other and the app.
Some still describe the calendar and finance pages we removed.
One tells it to undo a change with a command it is blocked from running.
One still says it may merge its own work, which we decided it must not.

The check before merging is usually done by the same assistant that wrote the code, reading its own summary of whether the tests passed.

GitHub's automatic checks also skip the full build — the one step that catches type mistakes — so a broken build can reach the merge button with every check green.

## Desired outcome

The instructions agree with each other and with the app as it is today.
The check before merging is done by a separate assistant that can only read, and it reads GitHub's own check results.
GitHub's checks include the full build.

## Who it is for

Whoever reviews and merges a change, at the moment of deciding whether to press merge.

## Constraints

Stays on the free tier for checks; no new services.
Must not weaken the guards that stop the assistant touching the database's migrations.

## Out of scope

- Working the review-load score out from the real change instead of guessing it.
- Test prompts that check each skill still does its job.
- Trimming background prose from the skills.
- Clearing leftover calendar and finance settings from the example environment file and packages that may no longer be used.
