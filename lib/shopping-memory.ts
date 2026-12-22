/**
 * What the shopping list has learned: the lookup key for an item name, the
 * suggestions shown while typing, the usuals offered before typing, and finding
 * the same item already on the list. Pure, so the server (which stores the key)
 * and the client (which suggests) share exactly one rule.
 */

/** One remembered item, as the add box needs it. */
export interface RememberedItem {
  key: string;
  name: string;
  category: string | null;
  timesAdded: number;
  /** Milliseconds since the epoch. */
  lastAddedAt: number;
}

export const MAX_SUGGESTIONS = 5;
export const MAX_USUALS = 8;
/** How often something must have been added before it counts as a usual. */
export const USUAL_MIN_TIMES_ADDED = 3;

/** The key an item name is remembered and matched under: trimmed, lower-cased. */
export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Up to five remembered items whose key contains what has been typed. Items
 * that start with it come first ("mi" offers milk before oat milk), then the
 * most added, then the most recent. The exact match is left out: it is already
 * what is typed, and its category is pre-selected instead.
 */
export function suggest(
  memory: RememberedItem[],
  typed: string,
  limit = MAX_SUGGESTIONS,
): RememberedItem[] {
  const query = nameKey(typed);
  if (!query) return [];
  return memory
    .filter((m) => m.key.includes(query) && m.key !== query)
    .sort(
      (a, b) =>
        Number(b.key.startsWith(query)) - Number(a.key.startsWith(query)) ||
        b.timesAdded - a.timesAdded ||
        b.lastAddedAt - a.lastAddedAt,
    )
    .slice(0, limit);
}

/**
 * What the household usually buys and is not waiting to be bought: items added
 * often enough, most added first, then most recent. A ticked item is offered
 * again.
 */
export function usuals(
  memory: RememberedItem[],
  items: { name: string; checked: boolean }[],
  limit = MAX_USUALS,
): RememberedItem[] {
  const waiting = new Set(items.filter((i) => !i.checked).map((i) => nameKey(i.name)));
  return memory
    .filter((m) => m.timesAdded >= USUAL_MIN_TIMES_ADDED && !waiting.has(m.key))
    .sort((a, b) => b.timesAdded - a.timesAdded || b.lastAddedAt - a.lastAddedAt)
    .slice(0, limit);
}

/** The remembered item whose name is exactly what was typed, if any. */
export function findRemembered(
  memory: RememberedItem[],
  typed: string,
): RememberedItem | undefined {
  const query = nameKey(typed);
  return query ? memory.find((m) => m.key === query) : undefined;
}

/** The unchecked item already on the list under this name, if any. */
export function findOnList<T extends { name: string; checked: boolean }>(
  items: T[],
  name: string,
): T | undefined {
  const key = nameKey(name);
  return key ? items.find((i) => !i.checked && nameKey(i.name) === key) : undefined;
}
