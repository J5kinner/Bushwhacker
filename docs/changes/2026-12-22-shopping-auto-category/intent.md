# A shopping list that does the work — intent

- **Date:** 2026-12-22
- **Status:** approved

## Problem

Adding something to the shopping list is two jobs: type the item, then open a list and choose where it belongs.
It is clunky on a phone, and skipping the second job leaves the item in a pile called "Other".
We also type the same things every week, one at a time, and the headings are not in the order we walk the shop.

## Desired outcome

Type "milk", press add, and it lands under Dairy.
The app shows where the item will go before it is added, and changing that is one tap.
If the app gets one wrong, moving the item once is enough: it goes to the right place next time.

The things we buy most are one tap away, before typing anything.
Typing "milk, eggs, bread" adds three items, each in its own place.
The headings follow the order we walk our shop, and we can change that order ourselves.

Most weeks: open the list, tap the usuals, type the few extras on one line, and never touch a category.

## Who it is for

Both of us, usually one-handed: in the kitchen as something runs out, or in the shop.

## Constraints

- Works with no signal, and does not slow down typing or adding.
- No running cost, and the list is not sent to another company.
- Uses the categories we already have in Settings, including ones we added ourselves.
- A category we choose by hand always wins.

## Out of scope

- Asking an AI service to sort items.
- Sorting recipe ingredients, which arrive as "2 cups plain flour" and need the amounts removed first.
- Voice, photo and barcode entry; the phone keyboard's own dictation is enough.
- Learning our route from the order we tick things off. Revisit only if ordering the headings by hand is not enough.
- A different order for each shop, aisle numbers and store maps.
- Re-sorting items already on the list.
