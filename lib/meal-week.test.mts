import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  dayLabels,
  diffDay,
  isRealDate,
  parseMealChanges,
  todayInTimeZone,
  weekDates,
  type DayDraft,
} from "./meal-week.ts";

const sydney = (iso: string) => todayInTimeZone("Australia/Sydney", new Date(iso));

test("todayInTimeZone: Sydney is a day ahead of UTC either side of midnight", () => {
  // Midnight in Sydney (UTC+11 in December) is 13:00 UTC the day before.
  assert.equal(sydney("2026-12-24T12:59:59Z"), "2026-12-24");
  assert.equal(sydney("2026-12-24T13:00:00Z"), "2026-12-25");
  assert.equal(todayInTimeZone("UTC", new Date("2026-12-24T13:00:00Z")), "2026-12-24");
});

test("todayInTimeZone and weekDates: daylight saving starting on 4 October 2026", () => {
  // Midnight before the change is UTC+10, the midnight after it is UTC+11.
  assert.equal(sydney("2026-10-03T13:59:59Z"), "2026-10-03");
  assert.equal(sydney("2026-10-03T14:00:00Z"), "2026-10-04");
  assert.equal(sydney("2026-10-04T12:59:59Z"), "2026-10-04");
  assert.equal(sydney("2026-10-04T13:00:00Z"), "2026-10-05");
  assert.deepEqual(weekDates("2026-10-02"), [
    "2026-10-02",
    "2026-10-03",
    "2026-10-04",
    "2026-10-05",
    "2026-10-06",
    "2026-10-07",
    "2026-10-08",
  ]);
});

test("todayInTimeZone and weekDates: daylight saving ending on 5 April 2026", () => {
  assert.equal(sydney("2026-04-04T12:59:59Z"), "2026-04-04");
  assert.equal(sydney("2026-04-04T13:00:00Z"), "2026-04-05");
  assert.equal(sydney("2026-04-05T13:59:59Z"), "2026-04-05");
  assert.equal(sydney("2026-04-05T14:00:00Z"), "2026-04-06");
  assert.deepEqual(weekDates("2026-04-03").slice(1, 4), [
    "2026-04-04",
    "2026-04-05",
    "2026-04-06",
  ]);
});

test("weekDates: rolls over the month and the year", () => {
  assert.deepEqual(weekDates("2026-12-28"), [
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
    "2027-01-03",
  ]);
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
});

test("isRealDate: rejects dates that do not exist or are not YYYY-MM-DD", () => {
  assert.equal(isRealDate("2026-12-24"), true);
  assert.equal(isRealDate("2028-02-29"), true);
  for (const bad of [
    "2026-02-30",
    "2026-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-1-5",
    "2026-12-24T00:00:00Z",
    "today",
    "",
  ]) {
    assert.equal(isRealDate(bad), false, bad);
  }
});

test("dayLabels: today is named, other days are weekday and date", () => {
  assert.deepEqual(dayLabels("2026-12-24", "2026-12-24"), {
    short: "Today",
    long: "Today, Thursday 24 December",
  });
  assert.deepEqual(dayLabels("2026-12-25", "2026-12-24"), {
    short: "Fri 25",
    long: "Friday 25 December",
  });
});

const RECIPE = "11111111-1111-4111-8111-111111111111";
const COOK = "22222222-2222-4222-8222-222222222222";
const blank = { title: "", recipeId: null, cookId: COOK };
const day: DayDraft = {
  breakfast: blank,
  lunch: { title: "Leftovers", recipeId: null, cookId: null },
  dinner: { title: "Pad Thai", recipeId: RECIPE, cookId: COOK },
};

test("diffDay: an untouched day changes nothing", () => {
  assert.deepEqual(diffDay(day, day), []);
  assert.deepEqual(diffDay(day, { ...day, breakfast: { ...blank, cookId: null } }), []);
  assert.deepEqual(diffDay(day, { ...day, lunch: { ...day.lunch, title: " Leftovers " } }), []);
});

test("diffDay: only the edited slots are sent, as a set or a clear", () => {
  assert.deepEqual(
    diffDay(day, {
      breakfast: { ...blank, title: " Porridge " },
      lunch: { ...day.lunch, title: "  " },
      dinner: day.dinner,
    }),
    [
      { slot: "breakfast", meal: { title: "Porridge", recipeId: null, cookId: COOK } },
      { slot: "lunch", meal: null },
    ],
  );
  assert.deepEqual(diffDay(day, { ...day, dinner: { ...day.dinner, cookId: null } }), [
    { slot: "dinner", meal: { title: "Pad Thai", recipeId: RECIPE, cookId: null } },
  ]);
});

test("parseMealChanges: accepts sets and clears, trimming the title", () => {
  assert.deepEqual(
    parseMealChanges([
      { slot: "dinner", meal: { title: " Soup ", recipeId: RECIPE, cookId: null } },
      { slot: "lunch", meal: null },
    ]),
    [
      { slot: "dinner", meal: { title: "Soup", recipeId: RECIPE, cookId: null } },
      { slot: "lunch", meal: null },
    ],
  );
});

test("parseMealChanges: rejects anything else", () => {
  const meal = { title: "Soup", recipeId: null, cookId: null };
  for (const bad of [
    null,
    "dinner",
    [null],
    [{ slot: "supper", meal }],
    [
      { slot: "dinner", meal },
      { slot: "dinner", meal: null },
    ],
    [{ slot: "dinner" }],
    [{ slot: "dinner", meal: { ...meal, title: "   " } }],
    [{ slot: "dinner", meal: { ...meal, title: "x".repeat(201) } }],
    [{ slot: "dinner", meal: { ...meal, recipeId: "nope" } }],
    [{ slot: "dinner", meal: { ...meal, cookId: 1 } }],
  ]) {
    assert.equal(parseMealChanges(bad), null, JSON.stringify(bad));
  }
});
