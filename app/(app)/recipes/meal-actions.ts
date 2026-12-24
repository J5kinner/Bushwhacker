"use server";

import { and, eq, inArray } from "drizzle-orm";
import { updateTag } from "next/cache";
import { getDb } from "@/db";
import { mealPlans, recipes } from "@/db/schema";
import { getCurrentUserId, getHouseholdId } from "@/lib/household";
import {
  addDays,
  isRealDate,
  parseMealChanges,
  todayInTimeZone,
  type MealChange,
} from "@/lib/meal-week";
import { CACHE_TAGS, getHouseholdMembers, getHouseholdTimezone } from "@/lib/queries";

/**
 * Saves the meals that were changed on one day. Slots left out are not touched, and where both
 * of us changed the same meal the last save wins.
 *
 * Expected failures come back as `{ error }`, because Next.js masks thrown error messages from
 * Server Actions in production.
 */
export async function saveMealDay(
  date: string,
  input: MealChange[],
): Promise<{ error: string } | undefined> {
  const [householdId, userId] = await Promise.all([getHouseholdId(), getCurrentUserId()]);
  const members = await getHouseholdMembers();
  if (!householdId || !members.some((m) => m.id === userId)) {
    return { error: "This account can't save meals yet." };
  }

  const changes = parseMealChanges(input);
  if (!changes || typeof date !== "string" || !isRealDate(date)) {
    return { error: "Couldn't save that meal." };
  }

  // From yesterday, so a sheet left open over midnight still saves.
  const today = todayInTimeZone(await getHouseholdTimezone(), new Date());
  if (date < addDays(today, -1) || date > addDays(today, 6)) {
    return { error: "That day is no longer in this week's plan." };
  }

  if (changes.some((c) => c.meal?.cookId && !members.some((m) => m.id === c.meal?.cookId))) {
    return { error: "Couldn't save that meal." };
  }

  const recipeIds = [...new Set(changes.flatMap((c) => c.meal?.recipeId ?? []))];
  if (recipeIds.length > 0) {
    const found = await getDb()
      .select({ id: recipes.id })
      .from(recipes)
      .where(and(inArray(recipes.id, recipeIds), eq(recipes.householdId, householdId)));
    if (found.length !== recipeIds.length) {
      return { error: "That recipe is no longer saved. Retype the dish name and try again." };
    }
  }

  const db = getDb();
  const [first, ...rest] = changes.map(({ slot, meal }) =>
    meal
      ? db
          .insert(mealPlans)
          .values({ householdId, date, slot, ...meal })
          .onConflictDoUpdate({
            target: [mealPlans.householdId, mealPlans.date, mealPlans.slot],
            set: meal,
          })
      : db
          .delete(mealPlans)
          .where(
            and(
              eq(mealPlans.householdId, householdId),
              eq(mealPlans.date, date),
              eq(mealPlans.slot, slot),
            ),
          ),
  );
  if (!first) return;
  // One transaction, so a day is never left half saved.
  await db.batch([first, ...rest]);

  updateTag(CACHE_TAGS.mealPlans);
}
