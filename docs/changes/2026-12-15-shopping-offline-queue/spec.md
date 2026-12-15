# Shopping: offline queue — spec

Follows `2026-12-15-shopping-added-by` and shares the intent written for it and this change.

## Queue

Every change (add, tick, delete, clear) is an op appended to an ordered queue in `localStorage`, keyed per signed-in user (`homesync:shopping-queue:<user id>`) because the server attributes a replayed add to whoever is signed in.
The list renders the server's items with the queue applied over them (`applyOps`), so a change appears at once, survives a reload, and is re-applied over fresh data after any refresh.
This replaces `useOptimistic`: the queue is the single place optimistic state lives.
The queue is read with `useSyncExternalStore`, so every component and tab sees the same one and nothing needs a mirrored copy.

Every write is read-merge-write: `updateStoredQueue` applies the change to what is in storage at that moment, so two tabs queueing at once keep each other's ops (ops are identified by `opId`).
A `storage` listener, plus an event for writes in the same tab, keeps what is on screen current.

Every op is idempotent, so a replay after a lost response is harmless:

- `addShoppingItem` takes an optional client-generated UUID, validated server-side, and inserts with `onConflictDoNothing`.
  The id also lets later queued ops refer to an item the server has not seen yet.
- `clearBoughtItems(ids)` replaces "clear every bought item".
  It deletes only the ids the user saw as bought, still ticked, in this household, so neither a replay nor an untick by the other person loses data.
- Tick and delete address an id; tick sets an absolute value.

## Replay driver

`<ShoppingSync>` is mounted in the app layout, so queued ops sync from any page and not only while `/shopping` is open.
Reading the signed-in user is request-time work, so the layout wraps it (with `LiveRefresh`) in its own Suspense boundary and the shell stays prerendered.
It uses no service worker: iOS has no Background Sync.
It flushes on load, on `online`, when the app returns to view, whenever something is queued, and every 20 seconds.

Ops are sent one at a time, in order, inside a transition so each action's refreshed data lands with its response.
A network failure stops the run and leaves the op queued.
So does any other failure: Next's client reports 502s, timeouts, captive portals and stale deploys as plain `Error`s, which are exactly the weak-signal case.
Each such failure adds to the op's `attempts`, and only the third in a row drops the op and reports the error (to the list, if it is open).

## Confirmation

An acknowledged op gets a `sent` timestamp and stays applied until the server's own items confirm it: an add by its id appearing, a tick by its value, a delete or clear by the ids being gone.
The list prunes confirmed ops when fresh data arrives; a fresh render alone never drops anything.
A short window (60 seconds) removes acknowledged ops that can never be confirmed, such as an item the other person deleted meanwhile.

## Refresh

`LiveRefresh` skips a refresh when the browser is offline or while the signed-in user has unsent shopping ops, so a poll never races a replay with stale data or fails with no signal.
Each replayed action refreshes the page itself.

## Note

"Offline · N changes waiting" shows only while the last send of a waiting op failed, so a normal in-flight tap never flashes it.

## Not done

Loading the page for the first time with no signal needs the service worker to serve it, which is outside this change.
No coalescing of queued ops: the queue holds a handful, and collapsing them needs to know which the server has seen.
