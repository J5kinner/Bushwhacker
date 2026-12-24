import { test } from "node:test";
import assert from "node:assert/strict";
import { relativeAge } from "./relative-age.ts";

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ago = (ms: number) => relativeAge(new Date(NOW - ms), NOW);

test("under a minute is just now", () => {
  assert.equal(ago(59_999), "just now");
});

test("a phone clock running ahead still reads as just now", () => {
  assert.equal(ago(-5 * MINUTE), "just now");
});

test("minutes, hours and days step up, with singular forms", () => {
  assert.equal(ago(MINUTE), "1 minute ago");
  assert.equal(ago(59 * MINUTE), "59 minutes ago");
  assert.equal(ago(HOUR), "1 hour ago");
  assert.equal(ago(23 * HOUR), "23 hours ago");
  assert.equal(ago(24 * HOUR), "1 day ago");
  assert.equal(ago(72 * HOUR), "3 days ago");
});
