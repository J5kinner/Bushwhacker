"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  appendOp,
  parseQueue,
  queueKey,
  updateStoredQueue,
  type NewShoppingOp,
  type ShoppingOp,
} from "./shopping-queue";

/** Fired in this tab after every write; `storage` only fires in the other tabs. */
const CHANGED = "homesync:shopping-queue-changed";
/** Fired in this tab when something new is queued, so the replay driver can start at once. */
export const ENQUEUED = "homesync:shopping-queue-enqueued";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(userId: string | null): string {
  if (!userId) return "";
  try {
    return localStorage.getItem(queueKey(userId)) ?? "";
  } catch {
    return "";
  }
}

/**
 * The stored queue for a user, kept live across components and tabs. Empty for
 * a signed-out visitor, and on the server, so it never causes a hydration
 * mismatch.
 */
export function useShoppingQueue(userId: string | null): ShoppingOp[] {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(userId),
    () => "",
  );
  return useMemo(() => parseQueue(raw), [raw]);
}

/** Read the queue straight from storage, for code that must not act on a stale render. */
export function readShoppingQueue(userId: string): ShoppingOp[] {
  return parseQueue(read(userId));
}

/**
 * Change the stored queue (see `updateStoredQueue`) and tell this tab's
 * listeners. Storage being full or blocked is swallowed: the change is lost
 * rather than breaking the screen.
 */
export function changeShoppingQueue(
  userId: string,
  change: (ops: ShoppingOp[]) => ShoppingOp[],
): void {
  try {
    if (updateStoredQueue(localStorage, queueKey(userId), change)) {
      window.dispatchEvent(new Event(CHANGED));
    }
  } catch {
    // Storage full or blocked (private mode).
  }
}

/** Queue a change made on screen and ask the driver to send it. */
export function enqueueShoppingOp(userId: string, op: NewShoppingOp): void {
  const queued: ShoppingOp = { ...op, opId: crypto.randomUUID() };
  changeShoppingQueue(userId, (ops) => appendOp(ops, queued));
  window.dispatchEvent(new Event(ENQUEUED));
}
