# Shopping: item memory and suggestions — spec

Builds on the schema from `2026-12-15-schema-and-housekeeping` (`shopping_item_memory`) and on the offline queue.
No schema change here.

## Memory

`addShoppingItem` upserts `shopping_item_memory` on every add from the shopping form: key is the lower-cased, trimmed name (`nameKey`), with the name as last typed, the category used, `times_added + 1` (capped at the `smallint` ceiling) and `last_added_at = now`.
Adds from recipes go through `recipes/actions.ts` and are deliberately untouched.
A replayed add inserts nothing and so does not count.

The page loads the household's 300 most recently added items (cached under its own tag, busted by each add) and passes them to the client, so suggestions need no request per keystroke.
Reading by recency means a long-forgotten one-off is what falls off the end; the client does the ranking.

`lib/shopping-memory.ts` holds the pure rules, shared by server and client:

- `suggest`: up to five items whose key contains the typed text; names that start with it first, then most added, then most recent; the exact match is left out.
- `findRemembered`: exact key match, used to pre-select the category while typing, only until the user picks a category themselves.
- A remembered category that no longer exists in Settings is ignored, since the select could not show it.

Tapping a suggestion fills the name and its category.
The chips ignore pointer-down, so the name box keeps focus and the tap is not lost when the keyboard closes.
