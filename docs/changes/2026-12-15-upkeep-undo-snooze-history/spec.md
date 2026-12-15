# Upkeep: undo, snooze and history — specification

- **Date:** 2026-12-15
- **Status:** approved

Built on the schema from [the December schema change](../2026-12-15-schema-and-housekeeping/spec.md): `chore_completions`, `chores.snoozed_until` and `chores.next_turn_user_id`.
No migration is added here.

The work ships as three stacked PRs, each building and passing on its own:
1. Turn override and household scoping.
2. Snooze and skip.
3. History and undo.

Each PR adds its own section below.

## Turn override

`getNextTurn` resolves: `next_turn_user_id` if it names a current member, else alternate from the last completer, else the chore's owner.
`updateChore` no longer writes the other person into `last_completed_by_id`, nor reassigns the owner; the sheet's "Whose turn?" picker writes `next_turn_user_id`.
The sheet only sends a turn when it was changed, so saving a title does not create an override.
The server only accepts a member of the household.
Completing a chore clears the override.

## Household scoping

Update, complete and delete all filter by `household_id` as well as id, so a chore id from another household is a no-op.
