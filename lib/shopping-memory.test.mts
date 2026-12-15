import { test } from "node:test";
import assert from "node:assert/strict";
import { findOnList, findRemembered, nameKey, suggest, type RememberedItem } from "./shopping-memory.ts";

const mem = (name: string, timesAdded: number, lastAddedAt = 0, category: string | null = null): RememberedItem => ({
  key: nameKey(name),
  name,
  category,
  timesAdded,
  lastAddedAt,
});

test("nameKey trims and lower-cases", () => {
  assert.equal(nameKey("  Milk "), "milk");
});

test("suggest matches anywhere in the key, case-insensitively", () => {
  const memory = [mem("Oat milk", 1), mem("Bread", 9), mem("Milk", 2)];
  assert.deepEqual(suggest(memory, "MIL").map((m) => m.name), ["Milk", "Oat milk"]);
});

test("suggest puts names that start with the text before ones that only contain it", () => {
  const memory = [mem("Oat milk", 9), mem("Milkybar", 1), mem("Milk", 2)];
  assert.deepEqual(suggest(memory, "mil").map((m) => m.name), ["Milk", "Milkybar", "Oat milk"]);
});

test("suggest then ranks by times added, then by recency", () => {
  const memory = [mem("Apple", 2, 10), mem("Apricot", 5, 1), mem("Avocado", 2, 99)];
  assert.deepEqual(suggest(memory, "a").map((m) => m.name), ["Apricot", "Avocado", "Apple"]);
});

test("suggest caps at five and ignores blank input and the exact match", () => {
  const memory = Array.from({ length: 8 }, (_, i) => mem(`Item ${i}`, i));
  assert.equal(suggest(memory, "item").length, 5);
  assert.deepEqual(suggest(memory, "   "), []);
  assert.deepEqual(suggest([mem("Milk", 1)], "milk"), []);
});

test("suggest does not reorder the memory it is given", () => {
  const memory = [mem("A1", 1), mem("A2", 2)];
  suggest(memory, "a");
  assert.equal(memory[0].name, "A1");
});

test("findRemembered needs the whole name", () => {
  const memory = [mem("Milk", 1, 0, "Dairy")];
  assert.equal(findRemembered(memory, " milk ")?.category, "Dairy");
  assert.equal(findRemembered(memory, "mil"), undefined);
});

test("findOnList only matches unchecked items", () => {
  const items = [
    { name: "Milk", checked: true },
    { name: "milk ", checked: false },
  ];
  assert.equal(findOnList(items, "MILK"), items[1]);
  assert.equal(findOnList([items[0]], "milk"), undefined);
  assert.equal(findOnList(items, ""), undefined);
});
