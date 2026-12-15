# Upkeep: undo, snooze and history — intent

- **Date:** 2026-12-15
- **Status:** approved (Jonah, in chat, 2026-12-15)

## Problem

Tapping the tick on a chore is too easy to do by accident, and there is no way to take it back.
Sometimes a chore is due on a day when it really cannot happen, and the only choices are to leave it sitting there looking overdue or to pretend it was done.
There is no way to see when something was last done beyond the most recent time.
Telling the app "it is Olivia's turn" works by quietly pretending Jonah just did it, which is a lie the app tells itself.

## Desired outcome

After ticking a chore off, a small "Done · Undo" message appears for a few seconds, and Undo puts everything back as it was.
A chore can be snoozed for a day, three days or a week, or skipped this time round, without it counting as done and without handing the turn to the other person.
A snoozed chore says so ("Snoozed until Thu") and stays out of the overdue list and the Quick tidy list until it comes back.
Opening a chore shows the last few times it was done and by whom, quietly, with no totals.
Choosing whose turn it is just sets whose turn it is.

## Who it is for

Both of us, on our phones, in the middle of the day.
Mostly the stray-tap moment, and the "not today, but I do not want to forget it" moment.

## Constraints

No guilt: snoozing is a normal thing to do and carries no penalty or label.
No scoreboards, no counts per person, nothing comparing who does more.
One thumb, and it has to feel instant.

## Out of scope

Totals, streaks or per-person counts of any kind.
A "clear snooze" button; snoozing again or ticking the chore off covers it.
Bringing back a snooze or a turn choice after an undo.
Suggested starter chores.
