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

## Snooze and skip

Pure logic in `lib/chore-decay.ts`, tested in `lib/chore-decay.test.mts`.

- `resolveDueDate`: last done (or created) plus the interval, unless `snoozed_until` is later, in which case that.
  A snooze earlier than the natural due date is ignored, so a snooze can only defer.
  `next_due_at` is always written from this function.
- `snoozed_until` in the future: urgency `snoozed`, label "Snoozed until Thu" (with the date when a week or more away).
  It is not overdue or due soon, and is not in Quick tidy.
  It has its own "Snoozed" section, soonest first.
- Once `snoozed_until` passes, the chore is due at that instant and decays from there, so it reads overdue from that moment, like any chore past its due date.
- `getSnoozeUntil`: 1 day, 3 days and 1 week add to the later of now and the current due date, so snoozing never pulls a chore earlier; snoozing again extends.
  "Skip this time" is the later of one interval from now and the current due date, so it never pulls an existing later snooze earlier.
  It records no completion and does not rotate the turn.
- Completing clears `snoozed_until`.
- The snooze and skip chips live in the chore sheet, for recurring chores only (a one-off has no due date to defer), and are 44px tall.
- There is no "clear snooze" button; snoozing again or completing the chore covers it.
- The "Snoozed until" weekday follows the device's timezone.
  The list uses the existing pattern of falling back to `new Date()` until the device clock is read, so this adds no new hydration mismatch beyond the existing day-count labels.

## History

`completeChore` inserts a `chore_completions` row (household, who, when) and updates the chore's `last_completed_*`, `next_due_at` and cleared snooze and turn in one `db.batch`, so the two cannot disagree.
It returns `"saved"` or `"failed"`, and validates both ids as UUIDs first.
The list loads the last five completions when a chore's sheet is opened, tags them with the chore they belong to, and the sheet shows them only for that chore, as "Olivia · Sat 13 Dec".
There are no totals and no per-person counts.
History is fetched client-side from an event handler, not during render, so there is no new hydration mismatch.

## Undo

- After a tick, a "Done · Undo" snackbar shows for six seconds above the bottom nav.
  It disappears and an error shows if the save does not succeed.
- A second tick on the same chore while its save is pending, or within two seconds of the last, is ignored.
- The completion id is generated on the phone and passed to the action, so Undo can name it before the server has replied; if tapped early it waits for the save.
- `undoCompleteChore(choreId, completionId)` is a single SQL statement: a CTE updates the chore back to the previous completion (or to never done) and the delete of the completion only runs if that update matched.
  The update matches only while the chore still points at that completion, nothing newer exists and the snooze is as it was read.
  If the partner completed in the meantime, nothing changes and the result is `"changed"`, which the phone reports as "Couldn't undo — it changed."
  The delete is scoped by completion id, chore and household.
- `next_due_at` is recomputed from the previous completion (or creation) plus the interval, keeping any snooze that is set.
- On the phone, undo restores only `last_completed_at`, `last_completed_by_id` and `next_due_at`.

### What undo does not restore

Completing clears `snoozed_until` and `next_turn_user_id`, and undo does not bring them back.
After an undo the turn goes back to alternation from the previous completer, and the chore is no longer snoozed unless it has been snoozed again since.
Only one undo is offered at a time: ticking a second chore replaces the snackbar.
After the six seconds there is no undo.

### Testing note

The undo statement is raw SQL and has only been type-checked, not run against Postgres.
It needs one manual try on a preview database: tick, undo, and tick-then-partner-ticks-then-undo.
