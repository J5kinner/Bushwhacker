import { test } from "node:test";
import assert from "node:assert/strict";
import { countRepeats, splitItems, splitTyping } from "./shopping-split.ts";

test("splitItems splits on commas and trims", () => {
  assert.deepEqual(splitItems("milk, eggs,bread "), ["milk", "eggs", "bread"]);
});

test("splitItems leaves a single item unchanged", () => {
  assert.deepEqual(splitItems("oat milk"), ["oat milk"]);
});

test("splitItems drops blanks from leading, trailing and double commas", () => {
  assert.deepEqual(splitItems(", milk,, eggs, "), ["milk", "eggs"]);
  assert.deepEqual(splitItems("milk,"), ["milk"]);
});

test("splitItems gives nothing for empty or comma-only text", () => {
  assert.deepEqual(splitItems(""), []);
  assert.deepEqual(splitItems(" , ,"), []);
});

test("splitItems keeps a comma between two digits", () => {
  assert.deepEqual(splitItems("1,5 L milk, 1,000 napkins"), ["1,5 L milk", "1,000 napkins"]);
  assert.deepEqual(splitItems("eggs,2 lemons"), ["eggs", "2 lemons"]);
  assert.deepEqual(splitItems("vitamin B12, eggs"), ["vitamin B12", "eggs"]);
});

test("splitItems never splits text with a link in it", () => {
  const text = "milk, eggs https://example.com/p/a,b";
  assert.deepEqual(splitItems(` ${text} `), [text]);
});

test("splitTyping gives the text after the last separator and what precedes it", () => {
  assert.deepEqual(splitTyping("milk, eggs, br"), { before: "milk, eggs,", typing: "br" });
  assert.deepEqual(splitTyping("mil"), { before: "", typing: "mil" });
  assert.deepEqual(splitTyping("milk, "), { before: "milk,", typing: "" });
  assert.deepEqual(splitTyping("milk, 1,5 L"), { before: "milk,", typing: "1,5 L" });
});

test("splitTyping does not split a link", () => {
  const text = "https://example.com/a,b";
  assert.deepEqual(splitTyping(text), { before: "", typing: text });
});

test("countRepeats groups by name, keeping first-seen order and spelling", () => {
  assert.deepEqual(countRepeats(["Milk", "eggs", "milk"]), [
    { name: "Milk", count: 2 },
    { name: "eggs", count: 1 },
  ]);
  assert.deepEqual(countRepeats([]), []);
});
