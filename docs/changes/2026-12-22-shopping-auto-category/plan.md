# A shopping list that does the work — plan

- **Date:** 2026-12-22
- **Status:** approved

## How a category is chosen

The first rule that gives an answer wins:

1. The category picked by hand for this item.
2. The category remembered for this exact name (`shopping_item_memory`).
3. A built-in grocery word list, `guessCategory()`.
4. None, so the item goes under "Other".

It all runs on the phone, so it is instant and works offline.
A remembered item with no category falls through to rule 3, because the backfilled rows include items nobody ever sorted.
The cost is that deliberately choosing "Other" is not remembered.

### The word list

- Whole words only, ignoring case and simple plurals, so "ham" does not match "shampoo".
- The longest phrase wins: "peanut butter" beats "butter".
- On a tie, the last match wins, because the last word usually names the thing: "chicken stock" is a tin or jar, "tomato sauce" is a sauce.
- Australian names: capsicum, rocket, mince, Vegemite, Weet-Bix.

### Matching the household's own categories

The word list sorts into fixed kinds (produce, dairy, meat, frozen, cleaning and so on).
Each kind has a few heading words that are looked up in the household's category names, so "Meat" or "Butcher" both receive chicken.
If no category fits, the item goes under "Other"; categories are never created automatically.
The six defaults have nowhere for meat, frozen, drinks, cleaning or toiletries, so those need adding in Settings to benefit.

## Order of work

| PR | What it adds | Needs |
| --- | --- | --- |
| 0 | The December work, on `main` | — |
| 1 | Automatic category | 0 |
| 2 | Move an item to another category | 0 |
| 3 | One-tap usuals | 1 |
| 4 | Several items on one line | 1 |
| 5 | Categories in shop order | — |

The branches are stacked, each containing the ones before it, but every PR targets `main`.
Merging the last PR therefore lands all of them, and no PR can end up merged into a side branch as the December ones were.
Work can stop after any PR and leave something complete.
None of them needs a database migration.

## PR 0 — land the December work on `main`

PRs 63 and 65–71 were merged into `chore/db-batch-schema` after that branch had already gone into `main`, so their code never arrived.
This plan needs 69 (offline queue) and 70 (item memory).

- [ ] Branch from commit `e940ad4` on GitHub, which holds all eight, and open a PR into `main`.
- [ ] Run build, lint and tests, then check Shopping, Upkeep and Location on the preview.

No new migration: `0015` is already on `main`.

## PR 1 — choose the category automatically

- [ ] `lib/shopping-guess.ts`: word list and `guessCategory(name, categories)`, pure.
- [ ] `lib/shopping-guess.test.mts`: phrases, ties, plurals, whole words, renamed and missing categories, and pasted links.
- [ ] `app/(app)/shopping/shopping-list.tsx`:
  - `onNameChange` and `onPickSuggestion` use remembered, then guessed; a hand-picked category still wins.
  - The item box and Add button share one row.
  - The category select becomes a small "Goes in: Dairy" control, shown only once something is typed.

No server or database change: the add already sends its category, and the server already remembers it.

## PR 2 — move an item that landed in the wrong place

Today an item's category cannot be changed after it is added.

- [ ] `shopping-list.tsx`: add a category select to the panel that opens when an item's name is tapped.
- [ ] `lib/shopping-queue.ts` and tests: a `category` op in the type, `OP_TYPES`, `applyOps` and `isConfirmed`.
- [ ] `components/shopping-sync.tsx`: send the new op.
- [ ] `actions.ts`: `setShoppingItemCategory(id, category)`, household-scoped, which also updates the remembered category without counting another add.

## PR 3 — one-tap usuals

- [ ] `lib/shopping-memory.ts` and tests: `usuals(memory, items)`, pure.
  - Up to eight items added at least three times, most added first, then most recent.
  - Anything already on the list and not yet ticked is left out.
- [ ] `shopping-list.tsx`: show them in the existing suggestion row when the item box is focused and empty.
  - Tapping one adds it straight away, using the PR 1 category rules, and keeps the keyboard up.
  - They stay hidden when the box is not focused, so the bar takes no extra room in the shop.

Counting starts only when PR 0 is live, because the backfill gave every item a count of one.
Until something has been added three times, the row does not appear.
The page loads the 300 most recently added items, which is ample for this.

## PR 4 — several items on one line

- [ ] `lib/shopping-split.ts` and tests: `splitItems(text)`, pure.
  - Splits on commas, trims, and drops blanks.
  - Text containing a link is never split, because links can contain commas.
- [ ] `shopping-list.tsx`:
  - Move the body of `onAdd` into a function that adds one item, and call it for each part.
  - With more than one item, the category control reads "3 items, sorted for you" and cannot be changed; each item is sorted by the PR 1 rules.
  - Suggestions match the text after the last comma, and tapping one replaces only that part.
  - A name repeated on the same line becomes one item with a higher quantity. This must be counted within the line, because the on-screen list does not update between adds.

Each item is its own queued add, carrying how many were typed.
Review found two gaps in the add path, fixed here: a guess made from out-of-date memory no longer replaces a remembered category, and an add replayed after a lost response no longer counts twice.
"Tomatoes, tinned" becomes two items; "tinned tomatoes" is the way to write it.

## PR 5 — categories in shop order

`shopping_categories.position` already sets the heading order, but nothing can change it.

- [ ] `actions.ts`: `reorderShoppingCategories(ids)`, household-scoped.
  - Writes every position in one `UPDATE` statement, because the Neon HTTP driver has no interactive transactions.
  - Ignores ids that are not the household's, and keeps any category missing from the list at the end.
- [ ] `app/(app)/settings/category-manager.tsx`: up and down buttons on each row, 44px, updating at once.

Buttons rather than dragging: dragging by touch needs a new dependency and is harder to use one-handed or with a screen reader.
If both of us reorder at once, the last change wins.

## Review load

PR 0 is large, but its parts were each reviewed as separate PRs.
PR 1 is low to medium: three files, one of them mostly data.
PR 2 is medium: small edits across the queue, sync, action and list.
PR 3 is low, PR 4 is low to medium, and PR 5 is low.

## Risks

- **Wrong guesses.** The destination is visible before adding, and PR 2 makes a correction stick.
- **The control changing while typing.** Its row keeps a fixed height, so the bar does not jump with each letter.
- **A crowded add bar.** Usuals, suggestions and the category control share the bar, so only one chip row ever shows: usuals when the box is empty, suggestions when it is not.
- **An accidental tap on a usual.** It adds immediately, but the item can be deleted from the list as now.
- **Word list upkeep.** Unknown items need sorting by hand once, then memory takes over.

## Verify

- `pnpm run build`, `pnpm run lint` and `pnpm test` for each PR.
- On a phone: "milk" goes to Dairy without touching the category; a hand-picked category survives further typing.
- In airplane mode: add and move an item, reconnect, and both changes are kept.
- Usuals: tapping one adds it to the right category, removes it from the row and keeps the keyboard up.
- "milk, eggs, milk" gives Milk ×2 and Eggs; a pasted link with a comma stays one item.
- Moving a category in Settings changes the heading order on both phones.
