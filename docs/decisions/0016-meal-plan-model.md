# 0016. Meal plan stored as one row per planned meal

- **Status:** Proposed
- **Date:** 2026-12-24

## Context

The household plans up to three meals a day and both members may edit the same day at once.
A meal is free text or a saved recipe, and one or both of us cooks it.

## Decision

`meal_plans` holds one row per planned meal, unique on household, date and slot.
The date is a calendar `date`, not a timestamp.
The title is always stored, and the recipe link is cleared if the recipe is deleted.
A null cook means both of us.

## Consequences

Editing one meal never overwrites another, and the last save wins for the same meal.
An unplanned meal costs nothing to store or hide.
More than one dish per meal would need a change to the unique key.
A renamed recipe does not rename meals already planned from it.
