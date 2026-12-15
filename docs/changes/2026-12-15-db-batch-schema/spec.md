# December batch: shared database changes — spec

## Why one schema change for the whole batch

Four features in this batch each need a migration.
Drizzle's migrator applies only migrations newer than the last one applied, and per [ADR 0004](../../decisions/0004-database-migrations-on-deploy.md) a preview build may migrate the production database.
Four parallel PRs each generating their own `0015` would conflict in the journal, and regenerating one after its preview had already applied it would re-run its DDL and fail the next deploy.
So every schema change in the batch lands here, once, as `0015_batch_schema_dec_2026`.
The feature PRs are based on this branch and carry no migrations of their own.

## Schema

| Change | For |
| --- | --- |
| `households.home_latitude`, `home_longitude` (nullable, written together) | Location: "At home" / distance from home |
| `shopping_items.quantity` smallint, default 1, check 1–99 | Shopping: adding a duplicate bumps the count |
| `shopping_item_memory` (household, `name_key` unique per household, name, category, times added, last added) | Shopping: remembered category and suggestions |
| `chore_completions` (chore, household, who, when; cascades on chore delete) | Upkeep: history and undo |
| `chores.snoozed_until` | Upkeep: snooze / skip this time |
| `chores.next_turn_user_id` | Upkeep: override whose turn it is, without faking a completion |
| drop `users.activity_seen_at` | Leftover from the retired activity feed; nothing reads it |

The migration's generated DDL is followed by a hand-written backfill: one `chore_completions` row per chore that has been completed, and one `shopping_item_memory` row per distinct item currently on the list.

## Code touched

Only the two optimistic placeholders that build a full row type (`shopping-list.tsx`, `chores-list.tsx`) gain the new fields' defaults, so the app type-checks.
Household scoping of the chore and shopping mutations is done in the Upkeep and Shopping PRs, which rewrite those actions anyway.
