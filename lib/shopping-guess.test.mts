import { test } from "node:test";
import assert from "node:assert/strict";
import { guessCategory } from "./shopping-guess.ts";
import { DEFAULT_SHOPPING_CATEGORIES } from "./shopping-categories.ts";
import { extractLink } from "./links.ts";

const DEFAULTS = [...DEFAULT_SHOPPING_CATEGORIES];
const FULL = [
  ...DEFAULTS,
  "Meat",
  "Seafood",
  "Bakery",
  "Frozen",
  "Drinks",
  "Cleaning",
  "Toiletries",
  "Baby",
  "Pet",
];

function expect(categories: string[], table: Record<string, string | null>) {
  for (const [name, category] of Object.entries(table)) {
    assert.equal(guessCategory(name, categories), category, name);
  }
}

test("common items land where a household would look", () => {
  expect(FULL, {
    capsicum: "Fruit / vegetables",
    rocket: "Fruit / vegetables",
    bananas: "Fruit / vegetables",
    milk: "Dairy",
    "greek yoghurt": "Dairy",
    eggs: "Dairy",
    mince: "Meat",
    snags: "Meat",
    ham: "Meat",
    salmon: "Seafood",
    sourdough: "Bakery",
    spaghetti: "Grains / carbs / legumes",
    "Weet-Bix": "Grains / carbs / legumes",
    lentils: "Grains / carbs / legumes",
    chickpeas: "Tins / jars",
    Vegemite: "Tins / jars",
    mayonnaise: "Sauces",
    "olive oil": "Sauces",
    "Tim Tams": "Snacks",
    "salt and vinegar chips": "Snacks",
    "ice cream": "Frozen",
    "frozen peas": "Frozen",
    "orange juice": "Drinks",
    "dishwasher tablets": "Cleaning",
    "toilet paper": "Cleaning",
    shampoo: "Toiletries",
    nappies: "Baby",
    "baby wipes": "Baby",
    "dog food": "Pet",
  });
});

test("the longest phrase wins", () => {
  expect(FULL, { "tea towels": "Cleaning", "red wine vinegar": "Sauces" });
  expect(FULL, {
    "peanut butter": "Tins / jars",
    butter: "Dairy",
    "coconut milk": "Tins / jars",
    "almond milk": "Dairy",
    "cheese slices": "Dairy",
    "fabric conditioner": "Cleaning",
    "hand cream": "Toiletries",
  });
});

test("between equal matches the one that ends last wins", () => {
  expect(FULL, {
    "chicken stock": "Tins / jars",
    "tomato sauce": "Sauces",
    "milk chocolate": "Snacks",
    "egg noodles": "Grains / carbs / legumes",
    "apple juice": "Drinks",
  });
});

test("only whole words match", () => {
  expect(["Meat", "Toiletries"], { shampoo: "Toiletries", hamper: null });
  expect(DEFAULTS, { buttermelon: null, oatmealish: null });
});

test("plurals, case, punctuation, accents and amounts are ignored", () => {
  expect(FULL, {
    Tomatoes: "Fruit / vegetables",
    tomato: "Fruit / vegetables",
    berries: "Fruit / vegetables",
    berry: "Fruit / vegetables",
    peaches: "Fruit / vegetables",
    cookies: "Snacks",
    cookie: "Snacks",
    "WEET BIX": "Grains / carbs / legumes",
    "crème fraîche": "Dairy",
    "2L milk": "Dairy",
    "500g beef mince": "Meat",
    "3 x avocados!": "Fruit / vegetables",
  });
});

test("a kind with no fitting category gives null, not a weaker match", () => {
  expect(DEFAULTS, {
    chicken: null,
    "ice cream": null,
    "orange juice": null,
    shampoo: null,
    "dog food": null,
  });
  expect(["Meat", "Grains"], { "chicken pasta sauce": null });
});

test("kinds fall back to a sensible heading", () => {
  expect(DEFAULTS, { bread: "Grains / carbs / legumes", eggs: "Dairy" });
  expect(["Meat"], { prawns: "Meat" });
  expect(["Meat", "Fish"], { prawns: "Fish" });
});

test("renamed and custom categories are matched by their words, exactly as written", () => {
  expect(["Butcher"], { chicken: "Butcher" });
  expect(["Fruit & Veg", "The freezer"], { apples: "Fruit & Veg", gelato: "The freezer" });
  expect(["PETS"], { "cat litter": "PETS" });
  expect(["Aisle 4"], { milk: null });
});

test("unknown names, empty input and no categories give null", () => {
  expect(FULL, { "": null, "   ": null, "!!!": null, "birthday present": null });
  expect([], { milk: null });
});

test("the name left after a pasted link is what gets sorted", () => {
  const { name } = extractLink("oat milk https://www.coles.com.au/product/chicken-123");
  assert.equal(guessCategory(name, FULL), "Dairy");
});
