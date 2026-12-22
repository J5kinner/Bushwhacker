# Shopping: quantity — spec

Builds on the schema from `2026-12-15-schema-and-housekeeping` (`shopping_items.quantity`), the offline queue and the item memory.
No schema change here.

A name matching an unchecked item on the list raises that item's quantity (1 to 99, clamped in `clampQuantity` and again by the database check) instead of adding a line, with a note such as "Milk is already on the list — now ×2".

The merge is decided twice, on purpose:

- The client decides from what is on screen and sends `mergeInto: { id, quantity }` with the add.
  It is an absolute quantity, so replaying the queue cannot count twice, and it matches what the user saw.
  In the queue, an add with `mergeInto` sets that item's quantity rather than appending a line, and falls back to a new line if the target has gone.
  It counts as confirmed once the item has that quantity.
- The server also matches by name when `mergeInto` is absent or its target is gone (the other person added the same thing meanwhile) and bumps by one.
  That is one `UPDATE … SET quantity = least(quantity + 1, 99) … RETURNING`, so two simultaneous adds cannot both read the same quantity and lose a count.

Replays: a merge whose target is already at the requested quantity changes nothing and does not count towards `times_added`.
A replayed server-side name bump after a lost response would bump again; that needs a lost response and a simultaneous duplicate add, so it is accepted.

The absolute `mergeInto` and stepper paths are last-write-wins: if both of us set a quantity at once, the later write stands.
That is acceptable for a count between two people, and the alternative (relative deltas) makes replay unsafe.

## Interface

The row shows "×N" when N is above 1.
Tapping the name or the badge opens a compact minus/plus stepper (44px targets) under the name, because an item at quantity 1 has no badge to tap and the name is the largest target on the row.
The name button's accessible label includes the quantity, so a screen reader hears "Milk, quantity 2. Change quantity".
The stepper sends a `quantity` op, `setShoppingItemQuantity(id, n)`, also absolute, and the action checks that its id is a UUID.

## Scoping

Every new query and write filters on the household: the merge lookup and update, the name bump and the quantity update.
