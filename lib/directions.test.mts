import { test } from "node:test";
import assert from "node:assert/strict";
import { appleMapsUrl, googleMapsUrl } from "./directions.ts";

const SYDNEY = { latitude: -33.8688, longitude: 151.2093 };

test("the Google link goes to latitude then longitude", () => {
  assert.equal(
    googleMapsUrl(SYDNEY),
    "https://www.google.com/maps/dir/?api=1&destination=-33.868800,151.209300",
  );
});

test("the Apple link goes to latitude then longitude", () => {
  assert.equal(
    appleMapsUrl(SYDNEY),
    "https://maps.apple.com/directions?destination=-33.868800,151.209300",
  );
});

test("a tiny coordinate is never written in exponent form", () => {
  const url = googleMapsUrl({ latitude: 0.0000001, longitude: 151 });
  assert.equal(new URL(url).searchParams.get("destination"), "0.000000,151.000000");
});

test("both links carry how you are travelling, when it is known", () => {
  assert.equal(new URL(googleMapsUrl(SYDNEY, "walking")).searchParams.get("travelmode"), "walking");
  assert.equal(new URL(appleMapsUrl(SYDNEY, "driving")).searchParams.get("mode"), "driving");
});
