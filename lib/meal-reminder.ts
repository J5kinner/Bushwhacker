import type { Meal } from "./meal-week.ts";

export interface MealReminder {
  title: string;
  body: string;
}

/**
 * The afternoon reminder for one member: tonight's dinner, then tomorrow's breakfast and lunch,
 * which is everything they need to start before the next reminder.
 * Only meals they are cooking count, on their own or together. Null when there is nothing to do.
 */
export function mealReminder(
  memberId: string,
  meals: Meal[],
  today: string,
  tomorrow: string,
): MealReminder | null {
  const line = (label: string, date: string, slot: Meal["slot"]): string[] => {
    const meal = meals.find(
      (m) =>
        m.date === date &&
        m.slot === slot &&
        // A null cook means both of us.
        (m.cookId === null || m.cookId === memberId),
    );
    if (!meal) return [];
    return [`${label}: ${meal.title}${meal.cookId === null ? " (together)" : ""}`];
  };

  const tonight = line("Dinner", today, "dinner");
  const next = [
    ...line("Tomorrow's breakfast", tomorrow, "breakfast"),
    ...line("Tomorrow's lunch", tomorrow, "lunch"),
  ];
  if (tonight.length + next.length === 0) return null;
  return {
    title: tonight.length > 0 ? "You're cooking tonight" : "You're cooking tomorrow",
    body: [...tonight, ...next].join("\n"),
  };
}
