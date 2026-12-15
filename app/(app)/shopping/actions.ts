"use server";

import { and, eq, max, sql } from "drizzle-orm";
import { updateTag } from "next/cache";
import { getDb } from "@/db";
import { shoppingItems, shoppingCategories } from "@/db/schema";
import { getCurrentUserId, getHouseholdId } from "@/lib/household";
import { extractLink } from "@/lib/links";
import { CACHE_TAGS } from "@/lib/queries";

// Every write below starts by resolving the household. A deployment with no
// database, or with a database that has no household seeded, has nowhere to put
// the row: fail closed and return early instead of throwing a 500 at the user —
// the SetupNotice on the page says which step is missing.

export async function addShoppingItem(input: {
  name: string;
  category?: string | null;
}) {
  // `input.name` is the raw typed text; the server is the source of truth for
  // splitting out any pasted product URL.
  const { name, url } = extractLink(input.name);
  if (!name) return;
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb().insert(shoppingItems).values({
    householdId,
    name,
    url,
    category: input.category?.trim() || null,
    addedById: await getCurrentUserId(),
  });
  updateTag(CACHE_TAGS.shoppingItems);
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

/** Remove every checked item for the household in one go, after a shop. */
export async function clearBoughtItems() {
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .delete(shoppingItems)
    .where(
      and(
        eq(shoppingItems.householdId, householdId),
        eq(shoppingItems.checked, true),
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
