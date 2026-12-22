# Shopping: added by and household scoping — spec

`addShoppingItem` sets `added_by_id` from `getCurrentUserId()`.
The page passes the household's members as an id-to-first-name map, and each row shows a muted "Added by Olivia" line when the adder is known.
Optimistic items carry the current user's id, so the line is right before the server replies.

`setShoppingItemChecked` and `deleteShoppingItem` now filter on the household as well as the id, as `removeShoppingCategory` already did.
