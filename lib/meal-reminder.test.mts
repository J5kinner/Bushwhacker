import { test } from "node:test";
import assert from "node:assert/strict";
import { mealReminder } from "./meal-reminder.ts";
import type { Meal, MealSlot } from "./meal-week.ts";

const TODAY = "2026-12-31";
const TOMORROW = "2027-01-01";

const meal = (date: string, slot: MealSlot, title: string, cookId: string | null): Meal => ({
  date,
  slot,
  title,
  cookId,
  recipeId: null,
});
const remind = (memberId: string, meals: Meal[]) =>
  mealReminder(memberId, meals, TODAY, TOMORROW);

test("mealReminder: tonight's dinner first, then tomorrow's breakfast and lunch", () => {
  const meals = [
    meal(TOMORROW, "lunch", "Soup", "a"),
    meal(TOMORROW, "breakfast", "Oats", "a"),
    meal(TODAY, "dinner", "Pad Thai", "a"),
  ];
  assert.deepEqual(remind("a", meals), {
    title: "You're cooking tonight",
    body: "Dinner: Pad Thai\nTomorrow's breakfast: Oats\nTomorrow's lunch: Soup",
  });
});

test("mealReminder: only the person cooking is reminded", () => {
  const meals = [meal(TODAY, "dinner", "Pad Thai", "a")];
  assert.notEqual(remind("a", meals), null);
  assert.equal(remind("b", meals), null);
});

test("mealReminder: a shared meal reminds both", () => {
  const meals = [meal(TODAY, "dinner", "Roast", null)];
  assert.equal(remind("a", meals)?.body, "Dinner: Roast (together)");
  assert.deepEqual(remind("a", meals), remind("b", meals));
});

test("mealReminder: says tomorrow when there is no dinner to cook tonight", () => {
  const meals = [
    meal(TODAY, "dinner", "Pad Thai", "b"),
    meal(TOMORROW, "breakfast", "Pancakes", "a"),
  ];
  assert.deepEqual(remind("a", meals), {
    title: "You're cooking tomorrow",
    body: "Tomorrow's breakfast: Pancakes",
  });
});

test("mealReminder: meals already past, or due after the next reminder, are left out", () => {
  const meals = [
    meal(TODAY, "breakfast", "Oats", "a"),
    meal(TODAY, "lunch", "Soup", "a"),
    meal(TOMORROW, "dinner", "Tacos", "a"),
  ];
  assert.equal(remind("a", meals), null);
});

test("mealReminder: nothing planned means no reminder", () => {
  assert.equal(remind("a", []), null);
});
