import { test } from "node:test";
import assert from "node:assert/strict";
import { blocksCars, roadUse } from "./road-rules.ts";

test("an ordinary street carries cars both ways, and walkers", () => {
  const use = roadUse({ highway: "residential" })!;
  assert.deepEqual([use.carForward, use.carBackward, use.foot, use.main], [true, true, true, false]);
});

test("one-way streets bind cars but not walkers", () => {
  const forward = roadUse({ highway: "primary", oneway: "yes" })!;
  assert.deepEqual([forward.carForward, forward.carBackward, forward.foot], [true, false, true]);
  const backward = roadUse({ highway: "primary", oneway: "-1" })!;
  assert.deepEqual([backward.carForward, backward.carBackward], [false, true]);
});

test("motorways and roundabouts are one-way without saying so", () => {
  assert.equal(roadUse({ highway: "motorway" })!.carBackward, false);
  assert.equal(roadUse({ highway: "tertiary", junction: "roundabout" })!.carBackward, false);
  assert.equal(roadUse({ highway: "motorway", oneway: "no" })!.carBackward, true);
});

test("walkers are kept off highways and cars off footpaths", () => {
  assert.equal(roadUse({ highway: "trunk", access: "yes" })!.foot, false);
  assert.equal(roadUse({ highway: "trunk", sidewalk: "left" })!.foot, true);
  assert.equal(roadUse({ highway: "trunk", foot: "yes" })!.foot, true);
  assert.equal(roadUse({ highway: "motorway" })!.foot, false);
  for (const highway of ["footway", "corridor"]) {
    const path = roadUse({ highway })!;
    assert.deepEqual([path.carForward, path.foot], [false, true], highway);
  }
});

test("private roads are closed, and the most specific tag wins", () => {
  assert.equal(roadUse({ highway: "service", access: "private" }), null);
  const busway = roadUse({ highway: "service", access: "no", foot: "yes" })!;
  assert.deepEqual([busway.carForward, busway.foot], [false, true]);
  assert.equal(roadUse({ highway: "service", service: "driveway" }), null);
});

test("fire trails are for cars only when they say so", () => {
  assert.equal(roadUse({ highway: "track" })!.carForward, false);
  assert.equal(roadUse({ highway: "track", motor_vehicle: "yes" })!.carForward, true);
});

test("car ferries count as roads, passenger ferries do not", () => {
  assert.equal(roadUse({ route: "ferry", motor_vehicle: "yes" })!.carForward, true);
  assert.equal(roadUse({ route: "ferry", foot: "yes" }), null);
});

test("speeds stay below the limit, and gravel is slower", () => {
  assert.ok(roadUse({ highway: "primary", maxspeed: "80" })!.carKmh < 80);
  assert.ok(roadUse({ highway: "primary", maxspeed: "100", surface: "gravel" })!.carKmh <= 60);
});

test("permit-only and similar roads are closed, unknown ones are not", () => {
  for (const access of ["permit", "delivery", "residents", "bus", "restricted", "yes;private"]) {
    assert.equal(roadUse({ highway: "service", access }), null, access);
  }
  assert.equal(roadUse({ highway: "service", access: "unknown" })!.carForward, true);
  assert.equal(roadUse({ highway: "service", access: "discouraged" })!.carForward, true);
});

test("a road with one lane closed to cars is still open", () => {
  assert.equal(roadUse({ highway: "trunk", motor_vehicle: "no|yes|yes" })!.carForward, true);
  assert.equal(roadUse({ highway: "trunk", sidewalk: "left", motor_vehicle: "no|no" })!.carForward, false);
});

test("bollards stop cars, open gates do not, locked ones do", () => {
  assert.equal(blocksCars({ barrier: "gate", locked: "yes" }), true);
  assert.equal(blocksCars({ barrier: "gate", locked: "yes", motor_vehicle: "yes" }), false);
  assert.equal(blocksCars({ barrier: "bollard" }), true);
  assert.equal(blocksCars({ barrier: "gate" }), false);
  assert.equal(blocksCars({ barrier: "gate", access: "private" }), true);
  assert.equal(blocksCars({}), false);
});
