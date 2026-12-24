import { unstable_cache } from "next/cache";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import type { Session } from "next-auth";
import { getDb } from "@/db";
import {
  shoppingItems,
  shoppingCategories,
  shoppingItemMemory,
  chores,
  choreCompletions,
  recipes,
  mealPlans,
  users,
  userLocations,
  households,
} from "@/db/schema";
import { DEFAULT_SHOPPING_CATEGORIES } from "./shopping-categories";
import { getHouseholdId, getCurrentUserId } from "./household";
import { timed } from "./timing";
import type { Meal } from "./meal-week";
import { isDbConfigured } from "@/db";

/**
 * Read queries are cached server-side under a tag per domain, so navigations
 * are answered from the cache instead of Neon.
 * Server Actions revalidate the matching tag after each mutation, so the cache is never stale —
 * see CACHE_TAGS for the tag each mutation must bust.
 */
export const CACHE_TAGS = {
  shoppingItems: "shopping-items",
  shoppingCategories: "shopping-categories",
  shoppingMemory: "shopping-memory",
  chores: "chores",
  recipes: "recipes",
  mealPlans: "meal-plans",
  // Nothing in-app mutates a user row today, so nothing busts this tag yet —
  // it exists for correctness if that ever changes, not because it is needed now.
  users: "users",
} as const;

// Plenty for suggestions, and bounded so the whole set can ride along with the page.
const SHOPPING_MEMORY_LIMIT = 300;

const fetchShoppingMemory = unstable_cache(
  (householdId: string) =>
    timed("shopping-memory", () =>
      getDb()
        .select({
          nameKey: shoppingItemMemory.nameKey,
          name: shoppingItemMemory.name,
          category: shoppingItemMemory.category,
          timesAdded: shoppingItemMemory.timesAdded,
          lastAddedAt: shoppingItemMemory.lastAddedAt,
        })
        .from(shoppingItemMemory)
        .where(eq(shoppingItemMemory.householdId, householdId))
        // Most recent first, so a long-forgotten one-off is what falls off the
        // end; the client ranks what it gets by count.
        .orderBy(desc(shoppingItemMemory.lastAddedAt))
        .limit(SHOPPING_MEMORY_LIMIT),
    ),
  ["shopping-memory"],
  { tags: [CACHE_TAGS.shoppingMemory] },
);

/** What the household has added before, most recent first. Empty if no DB/household. */
export async function getShoppingMemory() {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return fetchShoppingMemory(householdId);
}

const fetchShoppingItems = unstable_cache(
  (householdId: string) =>
    timed("shopping-items", () =>
      getDb()
        .select()
        .from(shoppingItems)
        .where(eq(shoppingItems.householdId, householdId))
        .orderBy(asc(shoppingItems.createdAt)),
    ),
  ["shopping-items"],
  { tags: [CACHE_TAGS.shoppingItems] },
);

/** All shopping items for the household, oldest first. Empty if no DB/household. */
export async function getShoppingItems() {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return fetchShoppingItems(householdId);
}

const categoryOrder = [
  asc(shoppingCategories.position),
  asc(shoppingCategories.name),
] as const;

function selectCategories(householdId: string) {
  return getDb()
    .select()
    .from(shoppingCategories)
    .where(eq(shoppingCategories.householdId, householdId))
    .orderBy(...categoryOrder);
}

const fetchShoppingCategories = unstable_cache(
  (householdId: string) =>
    timed("shopping-categories", () => selectCategories(householdId)),
  ["shopping-categories"],
  { tags: [CACHE_TAGS.shoppingCategories] },
);

/**
 * The household's shopping categories, in walk order. Empty if no DB/household.
 *
 * The first time a household has none, this seeds the defaults so the dropdown
 * and Settings list start populated and fully editable. `onConflictDoNothing`
 * makes a concurrent double-seed harmless (the unique household+name constraint
 * would otherwise throw). Seeding happens outside the cached read — tags can't
 * be revalidated during render, so the write must not be cached; the empty
 * cached result self-heals on the next category mutation.
 */
export async function getShoppingCategories() {
  const householdId = await getHouseholdId();
  if (!householdId) return [];

  const existing = await fetchShoppingCategories(householdId);
  if (existing.length > 0) return existing;

  await getDb()
    .insert(shoppingCategories)
    .values(
      DEFAULT_SHOPPING_CATEGORIES.map((name, i) => ({
        householdId,
        name,
        position: i,
      })),
    )
    .onConflictDoNothing();
  return selectCategories(householdId);
}

const fetchRecipes = unstable_cache(
  (householdId: string) =>
    timed("recipes", () =>
      getDb()
        .select()
        .from(recipes)
        .where(eq(recipes.householdId, householdId))
        .orderBy(desc(recipes.createdAt)),
    ),
  ["recipes"],
  { tags: [CACHE_TAGS.recipes] },
);

/** Saved recipes for the household, newest first. Empty if no DB/household. */
export async function getRecipes() {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return fetchRecipes(householdId);
}

// The dates are arguments so they are part of the cache key: working out "today" in here would
// freeze whichever week was first cached.
const fetchMealPlans = unstable_cache(
  (householdId: string, from: string, to: string) =>
    timed("meal-plans", () =>
      getDb()
        .select({
          date: mealPlans.date,
          slot: mealPlans.slot,
          title: mealPlans.title,
          recipeId: mealPlans.recipeId,
          cookId: mealPlans.cookId,
        })
        .from(mealPlans)
        .where(
          and(
            eq(mealPlans.householdId, householdId),
            gte(mealPlans.date, from),
            lte(mealPlans.date, to),
          ),
        ),
    ),
  ["meal-plans"],
  { tags: [CACHE_TAGS.mealPlans] },
);

/** Meals planned from `from` to `to` inclusive (YYYY-MM-DD). Empty if no DB/household. */
export async function getMealPlans(from: string, to: string): Promise<Meal[]> {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return fetchMealPlans(householdId, from, to);
}

/**
 * The household's IANA timezone, which decides what "today" is.
 * Falls back to the schema default when there is no household yet.
 * Uncached: one cheap row.
 */
export async function getHouseholdTimezone(): Promise<string> {
  const fallback = "Australia/Sydney";
  const householdId = await getHouseholdId();
  if (!householdId) return fallback;

  const [row] = await timed("household-timezone", () =>
    getDb()
      .select({ timezone: households.timezone })
      .from(households)
      .where(eq(households.id, householdId))
      .limit(1),
  );
  return row?.timezone ?? fallback;
}

const fetchChores = unstable_cache(
  (householdId: string) =>
    timed("chores", () =>
      getDb()
        .select()
        .from(chores)
        .where(eq(chores.householdId, householdId))
        .orderBy(asc(chores.nextDueAt)),
    ),
  ["chores"],
  { tags: [CACHE_TAGS.chores] },
);

/** All chores for the household, soonest due first. */
export async function getChores() {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return fetchChores(householdId);
}

/**
 * The last few times a chore was done, newest first.
 * Not cached: it is read on demand when a chore's sheet opens, and must reflect an undo at once.
 */
export async function getRecentCompletions(choreId: string, limit = 5) {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return getDb()
    .select({
      id: choreCompletions.id,
      completedAt: choreCompletions.completedAt,
      completedById: choreCompletions.completedById,
    })
    .from(choreCompletions)
    .where(
      and(
        eq(choreCompletions.choreId, choreId),
        eq(choreCompletions.householdId, householdId),
      ),
    )
    .orderBy(desc(choreCompletions.completedAt))
    .limit(limit);
}

export interface HouseholdMember {
  id: string;
  name: string;
}

const fetchHouseholdMembers = unstable_cache(
  (householdId: string) =>
    timed("household-members", () =>
      getDb()
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.householdId, householdId))
        .orderBy(asc(users.name)),
    ),
  ["household-members"],
  { tags: [CACHE_TAGS.users] },
);

/** The household's members (id + name), for attendee pickers. Empty if no DB/household. */
export async function getHouseholdMembers(): Promise<HouseholdMember[]> {
  const householdId = await getHouseholdId();
  if (!householdId) return [];
  return fetchHouseholdMembers(householdId);
}

/**
 * A household member and their latest position, if any.
 * The position fields are null both for a member who has never shared and for one who has sharing
 * turned off, which the page distinguishes using `sharing`.
 */
export interface MemberLocation {
  userId: string;
  name: string;
  sharing: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  batteryPct: number | null;
  capturedAt: Date | null;
}

/**
 * Every household member with their latest known position, name order.
 *
 * Deliberately NOT wrapped in unstable_cache, unlike every other read in this
 * file.
 * Two reasons: the writer is an external HTTP client rather than a Server
 * Action, so the "mutate then bust the tag" pairing the others rely on does not
 * apply; and a stale cache here shows a confidently wrong pin, which is a worse
 * failure than a slightly old shopping list.
 * The cost is two rows queried only while somebody has the map open.
 */
export async function getMemberLocations(): Promise<MemberLocation[]> {
  const householdId = await getHouseholdId();
  if (!householdId) return [];

  return timed("member-locations", () =>
    getDb()
      .select({
        userId: users.id,
        name: users.name,
        sharing: users.locationSharing,
        latitude: userLocations.latitude,
        longitude: userLocations.longitude,
        accuracyM: userLocations.accuracyM,
        batteryPct: userLocations.batteryPct,
        capturedAt: userLocations.capturedAt,
      })
      .from(users)
      .leftJoin(userLocations, eq(userLocations.userId, users.id))
      .where(eq(users.householdId, householdId))
      .orderBy(asc(users.name)),
  );
}

/**
 * The household's pinned home, or null when it has not been set.
 * Both columns are written together, so either being null means unset.
 * Deliberately uncached: it is one cheap row, and `revalidatePath` in `setHome` keeps it fresh.
 */
export async function getHomeLocation(): Promise<{
  latitude: number;
  longitude: number;
} | null> {
  const householdId = await getHouseholdId();
  if (!householdId) return null;

  const [row] = await timed("household-home", () =>
    getDb()
      .select({
        latitude: households.homeLatitude,
        longitude: households.homeLongitude,
      })
      .from(households)
      .where(eq(households.id, householdId))
      .limit(1),
  );
  if (!row || row.latitude === null || row.longitude === null) return null;
  return { latitude: row.latitude, longitude: row.longitude };
}

/**
 * The signed-in member's dark-mode preference.
 * Defaults to false if unset/signed out.
 * Accepts an already-resolved session, so callers that already called `auth()`
 * (e.g. the root layout) don't trigger a second session lookup.
 */
export async function getCurrentUserDarkMode(
  session?: Session | null,
): Promise<boolean> {
  if (!isDbConfigured()) return false;
  const userId = await getCurrentUserId(session);
  if (!userId) return false;

  const [member] = await timed("user-dark-mode", () =>
    getDb()
      .select({ darkMode: users.darkMode })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );
  return member?.darkMode ?? false;
}
