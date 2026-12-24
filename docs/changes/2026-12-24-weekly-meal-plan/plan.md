# Weekly meal plan — plan

- **Date:** 2026-12-24
- **Status:** approved

## Shape

A seven-day strip sits at the top of Recipes, today first, 156px tall and scrolling sideways.
Each day is one button that opens a bottom sheet holding breakfast, lunch and dinner together.
Only planned meals are shown; an empty day shows "+".

## Order of work

| PR | What it adds | Needs |
| --- | --- | --- |
| 1 | Plan the week's meals and see who is cooking | — |
| 2 | A daily reminder push to whoever is cooking | 1 |

PR 2 is still to come, and is what meets "told in time to do something about it".

## PR 1

- [x] `db/schema.ts` and migration `0016`: `meal_plans`, one row per household, date and slot ([ADR 0016](../../decisions/0016-meal-plan-model.md)).
- [x] `lib/meal-week.ts` and tests: today in the household's timezone, the seven dates, labels, date and input checks, and which slots changed.
- [x] `lib/queries.ts`: meals for a date window, tagged `meal-plans`, and the household timezone.
- [x] `recipes/meal-actions.ts`: `saveMealDay`, validated, applying only the changed slots in one `db.batch`.
- [x] `recipes/meal-week.tsx` and `meal-day-sheet.tsx`: the strip and the sheet, with optimistic saving.
- [x] `recipes/page.tsx` and `loading.tsx`: place the strip and hold its height while loading.
- [x] `recipes/actions.ts`: deleting a recipe also refreshes the plan.

## Risks

- **Both editing one day.** Only changed meals are sent, so the other's edits survive; for the same meal the last save wins.
- **A sheet left open over midnight.** Saving yesterday is still accepted.
- **A failed save.** The strip rolls back and says so, but what was typed has to be typed again.
- **Migration.** `0016` only adds a table, and must be applied before the page can load.

## Verify

- `pnpm run build`, `pnpm run lint` and `pnpm test`.
- On a phone: the recipes stay visible under the strip, and the page never scrolls sideways.
- Plan a meal from a saved recipe, delete the recipe, and the dish name remains.
- Edit different meals on the same day from two phones, and both survive.
