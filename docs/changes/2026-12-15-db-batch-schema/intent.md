# December batch: shared database changes — intent

- **Date:** 2026-12-15
- **Status:** approved (Jonah, in chat, 2026-12-15)

## Problem

We agreed a batch of improvements across Shopping, Location and Upkeep.
Each needs a little more remembered than the app keeps today: how many of something to buy, what we have bought before, where home is, every time a chore was done, snoozes, and whose turn it is when we want to override it.

## Desired outcome

All of the batch's database changes land once, together, so the feature changes that follow can each be reviewed and merged on their own without tripping over each other.

## Who it is for

The two of us — but really the reviewer of the follow-up changes, who gets small, independent changes instead of a stack.

## Constraints

- Nothing visible changes in the app from this change alone.
- Existing chores keep their "last done" and existing list items are remembered.
- One thing nobody uses goes: a leftover "last seen the activity feed" marker from the retired calendar.

## Out of scope

- The features themselves; they follow in their own changes.
- Sending any notifications.
