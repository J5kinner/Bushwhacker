import { test } from "node:test";
import assert from "node:assert/strict";
import {
  describeDuration, describeGaps, describeNoRoute, hasMoved, type MemberRoute,
} from "./member-route.ts";

test("times read as minutes, then hours", () => {
  assert.equal(describeDuration(5), "About 1 min");
  assert.equal(describeDuration(18 * 60 + 20), "About 18 min");
  assert.equal(describeDuration(59 * 60 + 40), "About 1 h");
  assert.equal(describeDuration(80 * 60), "About 1 h 20 min");
});

test("only a gap worth mentioning is mentioned", () => {
  assert.deepEqual(describeGaps({ from: 40, to: 150 }, "Alex"), []);
  assert.deepEqual(describeGaps({ from: 0, to: 1306 }, "Alex"), [
    "The route stops 1.3 km short of Alex.",
  ]);
  assert.deepEqual(describeGaps({ from: 420, to: 0 }, "Alex"), ["The route starts 420 m from you."]);
});

test("the reason for no route fits how you are travelling", () => {
  assert.match(describeNoRoute("no-route", "driving"), /drive/);
  assert.match(describeNoRoute("no-route", "walking"), /walk/);
});

test("drifting is not moving, for either person", () => {
  const here = { latitude: -33.87, longitude: 151.2 };
  const drifted = { latitude: -33.8705, longitude: 151.2 };
  const moved = { latitude: -33.872, longitude: 151.2 };
  const route: MemberRoute = {
    ok: true, points: [], metres: 0, seconds: 0, gaps: { from: 0, to: 0 }, from: here, to: here,
  };
  assert.equal(hasMoved(route, drifted, drifted), false);
  assert.equal(hasMoved(route, moved, here), true);
  assert.equal(hasMoved(route, here, moved), true);
});
