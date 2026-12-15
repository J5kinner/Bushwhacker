# Location home — intent

- **Date:** 2026-12-15
- **Status:** approved (Jonah, in chat, 2026-12-15)

## Problem

Each person's row on the Location page shows a pair of long numbers, like `-33.86881, 151.20929`.
They mean nothing to either of us.
What we actually want to know is whether the other person is home yet, and if not, how far away they are.

## Desired outcome

We tell the app where home is once, from a phone standing at home.
After that, each row says "At home", or "2.4 km from home".
The map shows where home is.
If home has not been set, the row says so and points to Settings.

## Who it is for

Both of us, glancing at the Location tab on the way home or while waiting for the other person.

## Constraints

No location history is kept.
Home is a single point for the household, set deliberately by tapping a button, never guessed.
It must work on one iPhone and one Android.

## Out of scope

Travel-time estimates, "arriving home" notifications, and any record of where anyone has been.
