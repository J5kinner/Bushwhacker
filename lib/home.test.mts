import { test } from "node:test";
import assert from "node:assert/strict";
import {
  homeStatus,
  describeHomeStatus,
  isHomeSet,
  isValidCoordinates,
  HOME_RADIUS_M,
  HOME_MAX_ACCURACY_M,
} from "./home.ts";

const HOME = { latitude: -37.8136, longitude: 144.9631 };

/** A point roughly `metres` due north of home (one degree of latitude is ~111,195 m). */
const northOf = (metres: number) => ({
  latitude: HOME.latitude + metres / 111_195,
  longitude: HOME.longitude,
});

test("standing at home is at home", () => {
  const s = homeStatus(HOME, 10, HOME);
  assert.equal(s.atHome, true);
  assert.equal(describeHomeStatus(s), "At home");
});

test("just inside the radius is at home, just outside is not", () => {
  assert.equal(homeStatus(northOf(HOME_RADIUS_M - 5), 0, HOME).atHome, true);
  assert.equal(homeStatus(northOf(HOME_RADIUS_M + 5), 0, HOME).atHome, false);
});

test("a missing accuracy is treated as exact", () => {
  assert.equal(homeStatus(northOf(HOME_RADIUS_M - 5), null, HOME).atHome, true);
  assert.equal(homeStatus(northOf(HOME_RADIUS_M + 5), null, HOME).atHome, false);
});

test("reported accuracy widens the radius", () => {
  const p = northOf(HOME_RADIUS_M + 80);
  assert.equal(homeStatus(p, 0, HOME).atHome, false);
  assert.equal(homeStatus(p, 100, HOME).atHome, true);
});

test("a fix vaguer than the cap never claims at home", () => {
  const s = homeStatus(HOME, HOME_MAX_ACCURACY_M + 1, HOME);
  assert.equal(s.atHome, false);
  assert.equal(homeStatus(HOME, HOME_MAX_ACCURACY_M, HOME).atHome, true);
});

test("describeHomeStatus uses metres under a kilometre", () => {
  assert.equal(
    describeHomeStatus({ distanceM: 349.6, atHome: false }),
    "350 m from home",
  );
});

test("describeHomeStatus uses one decimal of kilometres from a kilometre", () => {
  assert.equal(
    describeHomeStatus({ distanceM: 2_449, atHome: false }),
    "2.4 km from home",
  );
  assert.equal(
    describeHomeStatus({ distanceM: 1_000, atHome: false }),
    "1.0 km from home",
  );
  assert.equal(
    describeHomeStatus({ distanceM: 25_040, atHome: false }),
    "25.0 km from home",
  );
});

test("isHomeSet needs both values", () => {
  assert.equal(isHomeSet(null, null), false);
  assert.equal(isHomeSet(-37.8, null), false);
  assert.equal(isHomeSet(null, 144.9), false);
  assert.equal(isHomeSet(-37.8, 144.9), true);
});

test("isValidCoordinates enforces ranges and finiteness", () => {
  assert.equal(isValidCoordinates(-37.8, 144.9), true);
  assert.equal(isValidCoordinates(90, 180), true);
  assert.equal(isValidCoordinates(91, 0), false);
  assert.equal(isValidCoordinates(0, -181), false);
  assert.equal(isValidCoordinates(Number.NaN, 0), false);
  assert.equal(isValidCoordinates(0, Number.POSITIVE_INFINITY), false);
});
