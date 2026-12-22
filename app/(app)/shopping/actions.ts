"use server";

import { and, eq, inArray, max, sql } from "drizzle-orm";
import { updateTag } from "next/cache";
import { getDb } from "@/db";
import { shoppingItems, shoppingItemMemory, shoppingCategories } from "@/db/schema";
import { getCurrentUserId, getHouseholdId } from "@/lib/household";
import { extractLink } from "@/lib/links";
import { CACHE_TAGS } from "@/lib/queries";
import { nameKey } from "@/lib/shopping-memory";
import { MAX_QUANTITY, clampQuantity, isUuid } from "@/lib/shopping-queue";

// Every write below starts by resolving the household. A deployment with no
// database, or with a database that has no household seeded, has nowhere to put
// the row: fail closed and return early instead of throwing a 500 at the user —
// the SetupNotice on the page says which step is missing.

/**
 * `input.id` is optional and client-generated: the offline queue gives each new
 * item its id up front so a replayed add is a no-op and later queued changes
 * can refer to the item before the server has seen it.
 *
 * Adding a name already on the list (unchecked) raises that item's quantity
 * instead of adding a second line. `input.mergeInto` is the client's own view of
 * that: an absolute quantity for a named item, so a replay cannot count twice.
 * Without it, or if that item has gone, the match is found by name here and
 * bumped by `input.count` (how many were typed, one by default) in a single
 * statement.
 *
 * Every add teaches the household's item memory (what the name was, its
 * category, how often it is added), which drives suggestions and the remembered
 * category. A replay changes nothing, so it is not counted again. The category
 * is usually the phone's guess, perhaps made from an out-of-date memory, so it
 * only replaces a remembered one when `input.picked` says it was chosen by hand.
 */
export async function addShoppingItem(input: {
  id?: string;
  name: string;
  category?: string | null;
  picked?: boolean;
  count?: number;
  mergeInto?: { id: string; quantity: number };
}) {
  // `input.name` is the raw typed text; the server is the source of truth for
  // splitting out any pasted product URL.
  const { name, url } = extractLink(input.name);
  if (!name) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;
  const db = getDb();
  const key = nameKey(name);
  const typedCategory = input.category?.trim() || null;
  const count = clampQuantity(input.count ?? 1);

  async function learn(category: string | null) {
    await db
      .insert(shoppingItemMemory)
      .values({ householdId: householdId!, nameKey: key, name, category })
      .onConflictDoUpdate({
        target: [shoppingItemMemory.householdId, shoppingItemMemory.nameKey],
        set: {
          name,
          category: input.picked
            ? category
            : sql`coalesce(${shoppingItemMemory.category}, ${category}::text)`,
          // smallint: stop at its ceiling rather than overflow on the 32,768th add.
          timesAdded: sql`least(${shoppingItemMemory.timesAdded} + 1, 32767)`,
          lastAddedAt: new Date(),
        },
      });
    updateTag(CACHE_TAGS.shoppingItems);
    updateTag(CACHE_TAGS.shoppingMemory);
  }

  // Already added under this id: a replay after a lost response. Without this it
  // would match its own row by name below and count twice.
  if (isUuid(input.id)) {
    const [existing] = await db
      .select({ id: shoppingItems.id })
      .from(shoppingItems)
      .where(and(eq(shoppingItems.id, input.id), eq(shoppingItems.householdId, householdId)))
      .limit(1);
    if (existing) return;
  }

  const mergeId = input.mergeInto?.id;
  if (input.mergeInto && isUuid(mergeId)) {
    const [target] = await db
      .select({ quantity: shoppingItems.quantity, category: shoppingItems.category })
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.id, mergeId),
          eq(shoppingItems.householdId, householdId),
          eq(shoppingItems.checked, false),
        ),
      )
      .limit(1);
    if (target) {
      const quantity = clampQuantity(input.mergeInto.quantity);
      // Already at that quantity: this is a replay, which must not count again.
      if (target.quantity === quantity) return;
      await db
        .update(shoppingItems)
        .set({ quantity })
        .where(and(eq(shoppingItems.id, mergeId), eq(shoppingItems.householdId, householdId)));
      await learn(typedCategory ?? target.category);
      return;
    }
  }

  const sameName = db
    .select({ id: shoppingItems.id })
    .from(shoppingItems)
    .where(
      and(
        eq(shoppingItems.householdId, householdId),
        eq(shoppingItems.checked, false),
        sql`lower(trim(${shoppingItems.name})) = ${key}`,
      ),
    )
    .limit(1);
  const [bumped] = await db
    .update(shoppingItems)
    .set({ quantity: sql`least(${shoppingItems.quantity} + ${count}::int, ${MAX_QUANTITY})` })
    .where(
      and(
        eq(shoppingItems.householdId, householdId),
        eq(shoppingItems.checked, false),
        inArray(shoppingItems.id, sameName),
      ),
    )
    .returning({ category: shoppingItems.category });
  if (bumped) {
    await learn(typedCategory ?? bumped.category);
    return;
  }

  const inserted = await db
    .insert(shoppingItems)
    .values({
      id: isUuid(input.id) ? input.id : undefined,
      householdId,
      name,
      url,
      category: typedCategory,
      quantity: count,
      addedById: await getCurrentUserId(),
    })
    .onConflictDoNothing({ target: shoppingItems.id })
    .returning({ id: shoppingItems.id });
  if (inserted.length === 0) return;
  await learn(typedCategory);
}

/**
 * Set how many of an item to buy, 1 to 99. An absolute value, so it is safe to
 * replay; if two of us set it at once the last write wins.
 */
export async function setShoppingItemQuantity(id: string, quantity: number) {
  if (!isUuid(id)) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .update(shoppingItems)
    .set({ quantity: clampQuantity(quantity) })
    .where(and(eq(shoppingItems.id, id), eq(shoppingItems.householdId, householdId)));
  updateTag(CACHE_TAGS.shoppingItems);
}

/**
 * Move an item to one of the household's categories (null is "Other") and
 * remember that for next time. An absolute value, so it is safe to replay; if
 * two of us set it at once the last write wins. A category that is no longer
 * the household's writes nothing. It is not another add, so an item already
 * remembered keeps its count and its date.
 */
export async function setShoppingItemCategory(id: string, category: string | null) {
  if (!isUuid(id)) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;
  const db = getDb();
  const next = category?.trim() || null;

  if (next) {
    const [known] = await db
      .select({ id: shoppingCategories.id })
      .from(shoppingCategories)
      .where(
        and(eq(shoppingCategories.householdId, householdId), eq(shoppingCategories.name, next)),
      )
      .limit(1);
    if (!known) return;
  }

  const [item] = await db
    .update(shoppingItems)
    .set({ category: next })
    .where(and(eq(shoppingItems.id, id), eq(shoppingItems.householdId, householdId)))
    .returning({ name: shoppingItems.name });
  if (!item) return;

  await db
    .insert(shoppingItemMemory)
    .values({ householdId, nameKey: nameKey(item.name), name: item.name, category: next })
    .onConflictDoUpdate({
      target: [shoppingItemMemory.householdId, shoppingItemMemory.nameKey],
      set: { category: next },
    });
  updateTag(CACHE_TAGS.shoppingItems);
  updateTag(CACHE_TAGS.shoppingMemory);
}

export async function setShoppingItemChecked(id: string, checked: boolean) {
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .update(shoppingItems)
    .set({ checked })
    .where(and(eq(shoppingItems.id, id), eq(shoppingItems.householdId, householdId)));
  updateTag(CACHE_TAGS.shoppingItems);
}

export async function deleteShoppingItem(id: string) {
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .delete(shoppingItems)
    .where(and(eq(shoppingItems.id, id), eq(shoppingItems.householdId, householdId)));
  updateTag(CACHE_TAGS.shoppingItems);
}

/**
 * Remove the given bought items after a shop. Takes the ids the user saw as
 * bought rather than "everything checked", so a replay of a queued clear never
 * deletes something the other person ticked in the meantime; an item unticked
 * since is also left alone.
 */
export async function clearBoughtItems(ids: string[]) {
  const wanted = ids.filter(isUuid).slice(0, 500);
  if (wanted.length === 0) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .delete(shoppingItems)
    .where(
      and(
        eq(shoppingItems.householdId, householdId),
        eq(shoppingItems.checked, true),
        inArray(shoppingItems.id, wanted),
      ),
    );
  updateTag(CACHE_TAGS.shoppingItems);
}

/**
 * Add a shopping category for the household. No-ops on blank input or a
 * case-insensitive duplicate; new categories sort last (highest position).
 */
export async function addShoppingCategory(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;
  const db = getDb();

  const [dupe] = await db
    .select({ id: shoppingCategories.id })
    .from(shoppingCategories)
    .where(
      and(
        eq(shoppingCategories.householdId, householdId),
        sql`lower(${shoppingCategories.name}) = ${trimmed.toLowerCase()}`,
      ),
    )
    .limit(1);
  if (dupe) return;

  const [agg] = await db
    .select({ max: max(shoppingCategories.position) })
    .from(shoppingCategories)
    .where(eq(shoppingCategories.householdId, householdId));

  await db
    .insert(shoppingCategories)
    .values({ householdId, name: trimmed, position: (agg?.max ?? -1) + 1 })
    .onConflictDoNothing();
  updateTag(CACHE_TAGS.shoppingCategories);
}

/**
 * Remove a household category. Items already labelled with it are moved to
 * "Other" (their `category` is nulled) before the category row is deleted.
 */
export async function removeShoppingCategory(id: string) {
  const householdId = await getHouseholdId();
  if (!householdId) return;
  const db = getDb();

  const [category] = await db
    .select({ name: shoppingCategories.name })
    .from(shoppingCategories)
    .where(
      and(
        eq(shoppingCategories.id, id),
        eq(shoppingCategories.householdId, householdId),
      ),
    )
    .limit(1);
  if (!category) return;

  await db
    .update(shoppingItems)
    .set({ category: null })
    .where(
      and(
        eq(shoppingItems.householdId, householdId),
        eq(shoppingItems.category, category.name),
      ),
    );
  await db
    .delete(shoppingCategories)
    .where(
      and(
        eq(shoppingCategories.id, id),
        eq(shoppingCategories.householdId, householdId),
      ),
    );
  updateTag(CACHE_TAGS.shoppingCategories);
  updateTag(CACHE_TAGS.shoppingItems);
}

/**
 * Set the order the household walks the shop: `ids` is every category id as the
 * user now sees them. An absolute order, so the last write wins. A category
 * missing from the list (the other person just added it) goes after the listed
 * ones, keeping its place relative to the other missing ones.
 */
export async function reorderShoppingCategories(ids: string[]) {
  // Lower-cased first so the same uuid in two cases cannot take two places.
  const wanted = [
    ...new Set(ids.filter(isUuid).map((id) => id.toLowerCase())),
  ].slice(0, 200);
  if (wanted.length === 0) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;

  const order = sql.join(
    wanted.map((id) => sql`${id}`),
    sql`, `,
  );
  // One statement, so the order is never left half-written. array_position is
  // 1-based and null for an unlisted id; the least() keeps that fallback within
  // smallint.
  await getDb()
    .update(shoppingCategories)
    .set({
      position: sql`coalesce(array_position(array[${order}]::uuid[], ${shoppingCategories.id}) - 1, ${wanted.length}::int + least(${shoppingCategories.position}, ${32767 - wanted.length}::int))::smallint`,
    })
    .where(eq(shoppingCategories.householdId, householdId));
  updateTag(CACHE_TAGS.shoppingCategories);
}
