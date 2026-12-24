/**
 * The weekly meal plan's pure logic: calendar days, and what a save from the day sheet changes.
 *
 * Days are YYYY-MM-DD strings throughout, and arithmetic on them is done in UTC, where every
 * day is 24 hours long. Adding 24h to a local instant would skip or repeat a day around
 * daylight saving.
 */

export const MEAL_SLOTS = ["breakfast", "lunch", "dinner"] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

export const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

export const MAX_MEAL_TITLE = 200;

export interface MealDetails {
  title: string;
  recipeId: string | null;
  /** Null means both of us. */
  cookId: string | null;
}

export interface Meal extends MealDetails {
  date: string;
  slot: MealSlot;
}

/** One slot to save on a day; a null meal clears it. */
export interface MealChange {
  slot: MealSlot;
  meal: MealDetails | null;
}

/** The three slots as the day sheet holds them; a blank title means not planned. */
export type DayDraft = Record<MealSlot, MealDetails>;

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function toUtc(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** The calendar date it is in `timeZone` at `instant`. */
export function todayInTimeZone(timeZone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addDays(date: string, days: number): string {
  const day = toUtc(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** `today` and the six days after it. */
export function weekDates(today: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(today, i));
}

/** Whether `value` is a YYYY-MM-DD date that exists, so not 2026-02-30. */
export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = toUtc(value);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/**
 * The column heading ("Today", "Fri 25") and the spoken form ("Today, Thursday 24 December").
 * Spelt out here rather than with Intl, so the server and the phone render identical text.
 */
export function dayLabels(date: string, today: string): { short: string; long: string } {
  const day = toUtc(date);
  const weekday = WEEKDAYS[day.getUTCDay()];
  const long = `${weekday} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
  if (date === today) return { short: "Today", long: `Today, ${long}` };
  return { short: `${weekday.slice(0, 3)} ${day.getUTCDate()}`, long };
}

/**
 * Only the slots that differ from what the sheet opened with.
 * Both of us may have the same day open, so an untouched meal must never be sent back over the
 * other's edit.
 */
export function diffDay(before: DayDraft, after: DayDraft): MealChange[] {
  return MEAL_SLOTS.flatMap((slot): MealChange[] => {
    const was = before[slot];
    const is = after[slot];
    const wasTitle = was.title.trim();
    const title = is.title.trim();
    if (!title) return wasTitle ? [{ slot, meal: null }] : [];
    const unchanged =
      title === wasTitle && is.recipeId === was.recipeId && is.cookId === was.cookId;
    if (unchanged) return [];
    return [{ slot, meal: { title, recipeId: is.recipeId, cookId: is.cookId } }];
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isOptionalId(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && UUID.test(value));
}

/**
 * Checks the shape of a save, which arrives from the network and may be anything, and trims
 * titles. Null when it is not acceptable.
 * Whether the recipe and cook belong to the household is checked against the database.
 */
export function parseMealChanges(input: unknown): MealChange[] | null {
  if (!Array.isArray(input) || input.length > MEAL_SLOTS.length) return null;
  const changes: MealChange[] = [];
  for (const item of input) {
    const { slot, meal } = (item ?? {}) as { slot?: unknown; meal?: unknown };
    if (!MEAL_SLOTS.includes(slot as MealSlot)) return null;
    if (changes.some((c) => c.slot === slot)) return null;
    if (meal === null) {
      changes.push({ slot: slot as MealSlot, meal: null });
      continue;
    }
    if (typeof meal !== "object") return null;
    const { title, recipeId, cookId } = meal as Record<string, unknown>;
    if (typeof title !== "string") return null;
    const trimmed = title.trim();
    if (!trimmed || trimmed.length > MAX_MEAL_TITLE) return null;
    if (!isOptionalId(recipeId) || !isOptionalId(cookId)) return null;
    changes.push({ slot: slot as MealSlot, meal: { title: trimmed, recipeId, cookId } });
  }
  return changes;
}
