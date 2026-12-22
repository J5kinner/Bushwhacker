/**
 * The shopping list's offline queue: pure logic, shared by the list component,
 * the replay driver, the server actions (UUID check) and LiveRefresh.
 *
 * Every change to the list is an op appended to an ordered queue that is kept
 * in localStorage. The screen shows the server's items with the queue applied
 * over them, so a change looks done the moment it is made, survives a reload,
 * and is replayed in order once there is signal again. Every op is idempotent
 * (adds carry a client id, the rest address ids and absolute values), so a
 * replay after a lost response is harmless.
 */
import type { ShoppingItem } from "../db/schema";

/** One queue per signed-in user: ops are attributed to whoever replays them. */
export function queueKey(userId: string): string {
  return `homesync:shopping-queue:${userId}`;
}

/** After this many failures in a row that were not the network, give up on an op. */
export const MAX_ATTEMPTS = 3;

/**
 * How long an acknowledged op may stay applied while waiting for the server's
 * data to confirm it. Most are confirmed within a refresh; this is the net for
 * ones that never can be (an add the server merged into another line, an item
 * the other person deleted).
 */
export const SENT_TTL_MS = 60_000;

/** The fields of an optimistic new item that survive JSON in localStorage. */
export interface QueuedItem {
  id: string;
  name: string;
  url: string | null;
  category: string | null;
  addedById: string | null;
  createdAt: string;
}

type OpBody =
  | {
      type: "add";
      item: QueuedItem;
      /** The text as typed; the server re-derives the name and link from it. */
      raw: string;
      /**
       * Set when the name matched an unchecked item already on the list: the add
       * becomes "make that item this quantity" rather than a second line. An
       * absolute quantity, not "plus one", so a replay cannot count twice.
       */
      mergeInto?: { id: string; quantity: number };
      /** How many were typed ("milk, milk"); one when absent. */
      count?: number;
      /** The category was chosen by hand, so it should replace the remembered one. */
      picked?: boolean;
    }
  | { type: "quantity"; id: string; quantity: number }
  | { type: "category"; id: string; category: string | null }
  | { type: "check"; id: string; checked: boolean }
  | { type: "delete"; id: string }
  | { type: "clear"; ids: string[] };

export type ShoppingOp = OpBody & {
  opId: string;
  /** Failures that were not the network (a server error), in a row. */
  attempts?: number;
  /** The last send failed, so the op is waiting on a better moment. */
  stalled?: true;
  /** When the server acknowledged it (ms). It stays applied until the server's data confirms it. */
  sent?: number;
};

/** An op as built by the UI, before it is given an id. */
export type NewShoppingOp = OpBody;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export const MAX_QUANTITY = 99;

/** A whole number from 1 to 99; anything else is pulled into range. */
export function clampQuantity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_QUANTITY, Math.max(1, Math.round(value)));
}

export function appendOp(ops: ShoppingOp[], op: ShoppingOp): ShoppingOp[] {
  return ops.some((o) => o.opId === op.opId) ? ops : [...ops, op];
}

function patchOp(ops: ShoppingOp[], opId: string, patch: Partial<ShoppingOp>): ShoppingOp[] {
  return ops.some((o) => o.opId === opId)
    ? ops.map((o) => (o.opId === opId ? ({ ...o, ...patch } as ShoppingOp) : o))
    : ops;
}

export function markSent(ops: ShoppingOp[], opId: string, now: number): ShoppingOp[] {
  return patchOp(ops, opId, { sent: now, stalled: undefined, attempts: undefined });
}

/** The send failed on the network: keep the op, note that it is waiting. */
export function markStalled(ops: ShoppingOp[], opId: string): ShoppingOp[] {
  return patchOp(ops, opId, { stalled: true });
}

/** The send failed for another reason: count it, and keep the op for now. */
export function recordFailure(ops: ShoppingOp[], opId: string): ShoppingOp[] {
  const current = ops.find((o) => o.opId === opId);
  return patchOp(ops, opId, { stalled: true, attempts: (current?.attempts ?? 0) + 1 });
}

export function removeOp(ops: ShoppingOp[], opId: string): ShoppingOp[] {
  return ops.filter((o) => o.opId !== opId);
}

export function pendingCount(ops: ShoppingOp[]): number {
  return ops.filter((o) => o.sent === undefined).length;
}

/** Whether the server's items show that this op has taken effect. */
export function isConfirmed(op: ShoppingOp, items: ShoppingItem[]): boolean {
  switch (op.type) {
    case "add":
      return (
        items.some((i) => i.id === op.item.id) ||
        (op.mergeInto !== undefined &&
          items.some(
            (i) => i.id === op.mergeInto?.id && i.quantity === clampQuantity(op.mergeInto.quantity),
          ))
      );
    case "quantity":
      return items.some((i) => i.id === op.id && i.quantity === clampQuantity(op.quantity));
    case "category":
      return items.some((i) => i.id === op.id && i.category === op.category);
    case "check":
      return items.some((i) => i.id === op.id && i.checked === op.checked);
    case "delete":
      return !items.some((i) => i.id === op.id);
    case "clear": {
      const ids = new Set(op.ids);
      return !items.some((i) => ids.has(i.id));
    }
  }
}

/** Forget acknowledged ops that the server's items now confirm. Same array if none. */
export function pruneConfirmed(ops: ShoppingOp[], items: ShoppingItem[]): ShoppingOp[] {
  const keep = ops.filter((o) => !(o.sent !== undefined && isConfirmed(o, items)));
  return keep.length === ops.length ? ops : keep;
}

/** Forget acknowledged ops that have waited out their confirmation window. Same array if none. */
export function purgeStale(ops: ShoppingOp[], now: number): ShoppingOp[] {
  const keep = ops.filter((o) => !(o.sent !== undefined && now - o.sent > SENT_TTL_MS));
  return keep.length === ops.length ? ops : keep;
}

/** The server's items with every queued op applied over them, in order. */
export function applyOps(items: ShoppingItem[], ops: ShoppingOp[]): ShoppingItem[] {
  let out = items;
  for (const op of ops) {
    switch (op.type) {
      case "add": {
        // Already there means the server has it (a replay, or a refresh that
        // landed first): never show it twice.
        if (out.some((i) => i.id === op.item.id)) break;
        const { mergeInto } = op;
        if (mergeInto && out.some((i) => i.id === mergeInto.id)) {
          out = out.map((i) =>
            i.id === mergeInto.id ? { ...i, quantity: clampQuantity(mergeInto.quantity) } : i,
          );
          break;
        }
        out = [
          ...out,
          {
            ...op.item,
            householdId: "optimistic",
            quantity: clampQuantity(op.count ?? 1),
            checked: false,
            createdAt: new Date(op.item.createdAt),
          },
        ];
        break;
      }
      case "quantity":
        out = out.map((i) =>
          i.id === op.id ? { ...i, quantity: clampQuantity(op.quantity) } : i,
        );
        break;
      case "category":
        out = out.map((i) => (i.id === op.id ? { ...i, category: op.category } : i));
        break;
      case "check":
        out = out.map((i) => (i.id === op.id ? { ...i, checked: op.checked } : i));
        break;
      case "delete":
        out = out.filter((i) => i.id !== op.id);
        break;
      case "clear": {
        const ids = new Set(op.ids);
        out = out.filter((i) => !(ids.has(i.id) && i.checked));
        break;
      }
    }
  }
  return out;
}

const OP_TYPES = new Set(["add", "check", "delete", "clear", "quantity", "category"]);

/** Read a stored queue, tolerating a missing, corrupt or hand-edited value. */
export function parseQueue(json: string | null): ShoppingOp[] {
  if (!json) return [];
  try {
    const data: unknown = JSON.parse(json);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (o): o is ShoppingOp =>
        typeof o === "object" &&
        o !== null &&
        typeof o.opId === "string" &&
        OP_TYPES.has(o.type),
    );
  } catch {
    return [];
  }
}

/**
 * Change the stored queue. The change is applied to what is in storage *now*,
 * not to a copy held in memory, so two tabs writing at once each build on the
 * other's ops instead of overwriting them. Returns the new queue, or null when
 * nothing needed writing.
 */
export function updateStoredQueue(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
  change: (ops: ShoppingOp[]) => ShoppingOp[],
): ShoppingOp[] | null {
  const current = parseQueue(storage.getItem(key));
  const next = change(current);
  if (next === current) return null;
  storage.setItem(key, JSON.stringify(next));
  return next;
}

/** True when something is still waiting to reach the server. */
export function hasPendingOps(storage: Pick<Storage, "getItem">, key: string): boolean {
  try {
    return pendingCount(parseQueue(storage.getItem(key))) > 0;
  } catch {
    return false;
  }
}

/**
 * Whether a failed server call was the network rather than the server saying
 * no. A fetch with no signal rejects with a TypeError ("Failed to fetch",
 * "Load failed", "NetworkError…"); a server error is a plain Error. If the
 * browser says it is offline, believe it whatever the error looked like. A
 * plain Error that is not recognised is *not* treated as a rejection by the
 * caller: it is retried, because a weak connection also surfaces as 502s,
 * timeouts and captive portals.
 */
export function isNetworkError(error: unknown, onLine: boolean): boolean {
  if (!onLine) return true;
  if (error instanceof TypeError) return true;
  return (
    error instanceof Error &&
    /failed to fetch|load failed|network ?error|network request failed/i.test(error.message)
  );
}
