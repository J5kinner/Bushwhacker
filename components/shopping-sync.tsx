"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import {
  addShoppingItem,
  clearBoughtItems,
  deleteShoppingItem,
  setShoppingItemCategory,
  setShoppingItemChecked,
  setShoppingItemQuantity,
} from "@/app/(app)/shopping/actions";
import {
  MAX_ATTEMPTS,
  isNetworkError,
  markSent,
  markStalled,
  purgeStale,
  recordFailure,
  removeOp,
  type ShoppingOp,
} from "@/lib/shopping-queue";
import {
  ENQUEUED,
  changeShoppingQueue,
  readShoppingQueue,
} from "@/lib/use-shopping-queue";

/** Fired when an op is given up on, so the shopping list can say so if it is open. */
export const SHOPPING_SYNC_ERROR = "homesync:shopping-sync-error";

// How often to try again while changes are waiting. Weak signal often leaves
// the browser "online" while every call fails, so no event announces recovery.
const RETRY_MS = 20_000;

/** Send one queued op to the server. Every op is safe to send twice. */
function sendOp(op: ShoppingOp): Promise<void> {
  switch (op.type) {
    case "add":
      return addShoppingItem({
        id: op.item.id,
        name: op.raw,
        category: op.item.category,
        mergeInto: op.mergeInto,
        count: op.count,
        picked: op.picked,
      });
    case "quantity":
      return setShoppingItemQuantity(op.id, op.quantity);
    case "category":
      return setShoppingItemCategory(op.id, op.category);
    case "check":
      return setShoppingItemChecked(op.id, op.checked);
    case "delete":
      return deleteShoppingItem(op.id);
    case "clear":
      return clearBoughtItems(op.ids);
  }
}

/**
 * Replays the shopping queue from anywhere in the app, so a change made at the
 * shops still goes through after the list is closed or the signal comes back on
 * another tab. iOS has no Background Sync, so this runs only while the app is
 * open: on load, when the network returns, when the app comes back into view,
 * whenever something is queued, and on a slow retry.
 *
 * Ops go one at a time, in order. A network failure stops the run and leaves the
 * op queued. So does any other failure, because a weak connection also shows up
 * as 502s, timeouts and captive-portal pages; only after MAX_ATTEMPTS of those in
 * a row is the op given up on and the error reported.
 *
 * Runs inside a transition so each action's refreshed data lands with its
 * response.
 */
export function ShoppingSync({ userId }: { userId: string | null }) {
  const [, startTransition] = useTransition();
  const flushing = useRef(false);

  const flush = useCallback(() => {
    if (!userId || flushing.current) return;
    flushing.current = true;
    startTransition(async () => {
      try {
        for (;;) {
          // Always from storage: another tab or the list may have changed it.
          const op = readShoppingQueue(userId).find((o) => o.sent === undefined);
          if (!op) break;
          try {
            await sendOp(op);
            changeShoppingQueue(userId, (ops) => markSent(ops, op.opId, Date.now()));
          } catch (e) {
            if (isNetworkError(e, navigator.onLine)) {
              changeShoppingQueue(userId, (ops) => markStalled(ops, op.opId));
              break;
            }
            if ((op.attempts ?? 0) + 1 >= MAX_ATTEMPTS) {
              changeShoppingQueue(userId, (ops) => removeOp(ops, op.opId));
              window.dispatchEvent(
                new CustomEvent(SHOPPING_SYNC_ERROR, {
                  detail: e instanceof Error ? e.message : "Something went wrong.",
                }),
              );
              continue;
            }
            changeShoppingQueue(userId, (ops) => recordFailure(ops, op.opId));
            break;
          }
        }
        changeShoppingQueue(userId, (ops) => purgeStale(ops, Date.now()));
      } finally {
        flushing.current = false;
      }
    });
  }, [userId]);

  useEffect(() => {
    flush();
    const onVisible = () => {
      if (document.visibilityState === "visible") flush();
    };
    const timer = setInterval(flush, RETRY_MS);
    window.addEventListener("online", flush);
    window.addEventListener(ENQUEUED, flush);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", flush);
      window.removeEventListener(ENQUEUED, flush);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [flush]);

  return null;
}
