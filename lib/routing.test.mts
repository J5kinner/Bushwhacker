import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRoadPack, RoadPack, type SourceBan } from "./road-pack.ts";
import { roadUse, type Tags } from "./road-rules.ts";
import { findRoute, type Route } from "./routing.ts";

// A made-up town: points are written "x,y" on a grid about 111 m apart, with
// x running east and y running north. It straddles squares on purpose, since
// the corner of four squares is at 0,0.
const CORNER = { latitude: -33.8, longitude: 151.1 };
const STEP = 0.001;

type Road = { line: string; tags: Tags };
const place = (x: number, y: number) => ({
  latitude: CORNER.latitude + y * STEP,
  longitude: CORNER.longitude + x * STEP,
});

function town(roads: Road[], options: { bans?: SourceBan[]; blocked?: string[]; signals?: string[]; minNetwork?: number } = {}) {
  const names: string[] = [];
  const ref = (name: string) => {
    if (!names.includes(name)) names.push(name);
    return names.indexOf(name);
  };
  const ways = roads.map((road, id) => ({
    id,
    refs: road.line.split(" ").map(ref),
    use: roadUse(road.tags)!,
  }));
  const bytes = buildRoadPack(
    {
      ways,
      bans: (options.bans ?? []).map((b) => ({ ...b })),
      position: (n) => {
        const [x, y] = names[n].split(",").map(Number);
        const p = place(x, y);
        return [p.latitude, p.longitude];
      },
      hasSignals: (n) => options.signals?.includes(names[n]) ?? false,
      blocksCars: (n) => options.blocked?.includes(names[n]) ?? false,
    },
    options.minNetwork ?? 0,
  );
  return { pack: new RoadPack((at, length) => bytes.subarray(at, at + length)), ref };
}

const street = (line: string, tags: Tags = {}): Road => ({
  line,
  tags: { highway: "residential", ...tags },
});

/** The route as grid points, ends included. */
function trace(route: ReturnType<typeof findRoute>): string {
  assert.ok(route.ok, `expected a route, got ${JSON.stringify(route)}`);
  return (route as Route).points
    .map(([lat, lon]) =>
      [(lon - CORNER.longitude) / STEP, (lat - CORNER.latitude) / STEP]
        .map((n) => String(Math.round(n * 10) / 10 + 0))
        .join(","),
    )
    .join(" ");
}

// Two ways from west to east: straight along the bottom, or around the top.
const LOOP = [street("-2,0 0,0"), street("0,0 1,0 2,0"), street("2,0 4,0"), street("0,0 0,2 2,2 2,0")];

test("takes the shorter way, starting and ending part-way along a road", () => {
  const { pack } = town(LOOP);
  const route = findRoute(pack, place(-1, 0), place(3, 0), "driving") as Route;
  assert.equal(trace(route), "-1,0 0,0 1,0 2,0 3,0");
  assert.ok(Math.abs(route.metres - 4 * 92.4) < 3, `${route.metres}`);
});

test("cars go around a one-way street that walkers can use", () => {
  const roads = [...LOOP];
  roads[1] = street("2,0 1,0 0,0", { oneway: "yes" });
  const { pack } = town(roads);
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "driving")),
    "-1,0 0,0 0,2 2,2 2,0 3,0",
  );
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "walking")),
    "-1,0 0,0 1,0 2,0 3,0",
  );
  assert.equal(
    trace(findRoute(pack, place(3, 0), place(-1, 0), "driving")),
    "3,0 2,0 1,0 0,0 -1,0",
  );
});

test("a banned turn sends cars the other way, and not walkers", () => {
  const { ref } = town(LOOP);
  const { pack } = town(LOOP, { bans: [{ fromWay: 0, via: ref("0,0"), toWay: 1, only: false }] });
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "driving")),
    "-1,0 0,0 0,2 2,2 2,0 3,0",
  );
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "walking")),
    "-1,0 0,0 1,0 2,0 3,0",
  );
});

test("an only-this-turn sign bans the others", () => {
  const { ref } = town(LOOP);
  const { pack } = town(LOOP, { bans: [{ fromWay: 0, via: ref("0,0"), toWay: 3, only: true }] });
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "driving")),
    "-1,0 0,0 0,2 2,2 2,0 3,0",
  );
});

test("a bollard stops cars and lets walkers through", () => {
  const { pack } = town(LOOP, { blocked: ["1,0"] });
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "driving")),
    "-1,0 0,0 0,2 2,2 2,0 3,0",
  );
  assert.equal(
    trace(findRoute(pack, place(-1, 0), place(3, 0), "walking")),
    "-1,0 0,0 1,0 2,0 3,0",
  );
});

test("traffic lights cost time without changing the distance", () => {
  const plain = findRoute(town(LOOP).pack, place(-1, 0), place(3, 0), "driving") as Route;
  const lit = findRoute(
    town(LOOP, { signals: ["1,0"] }).pack, place(-1, 0), place(3, 0), "driving",
  ) as Route;
  assert.ok(lit.seconds > plain.seconds);
  assert.equal(Math.round(lit.metres), Math.round(plain.metres));
});

test("two people on the same road get just the piece between them, either way", () => {
  const { pack } = town([street("0,0 1,0 2,0 3,0")]);
  assert.equal(trace(findRoute(pack, place(0.5, 0), place(2.5, 0), "driving")), "0.5,0 1,0 2,0 2.5,0");
  assert.equal(trace(findRoute(pack, place(2.5, 0), place(0.5, 0), "driving")), "2.5,0 2,0 1,0 0.5,0");
});

test("the wrong way up a one-way road means going around the block", () => {
  const { pack } = town([
    street("0,0 1,0 2,0", { oneway: "yes" }),
    street("2,0 2,1 0,1 0,0"),
  ]);
  assert.equal(
    trace(findRoute(pack, place(1.5, 0), place(0.5, 0), "driving")),
    "1.5,0 2,0 2,1 0,1 0,0 0.5,0",
  );
});

test("two people in the same spot are no distance apart", () => {
  const { pack } = town(LOOP);
  const route = findRoute(pack, place(1, 0), place(1, 0), "walking") as Route;
  assert.equal(route.ok, true);
  assert.ok(route.metres < 1 && route.seconds < 1);
});

test("roads that never meet give no route", () => {
  const { pack } = town([street("0,0 1,0"), street("0,5 1,5")]);
  assert.deepEqual(findRoute(pack, place(0.5, 0), place(0.5, 5), "driving"), {
    ok: false,
    reason: "no-route",
  });
});

test("somewhere with no roads is outside the area", () => {
  const { pack } = town(LOOP);
  assert.deepEqual(findRoute(pack, place(0, 0), place(100, 100), "driving"), {
    ok: false,
    reason: "outside-area",
  });
});

test("nobody is told to walk for days", () => {
  const { pack } = town(LOOP);
  assert.deepEqual(findRoute(pack, place(0, 0), place(1000, 0), "walking"), {
    ok: false,
    reason: "too-far",
  });
});

test("a long drive crosses the middle on main roads only", () => {
  // Local shortcut and main road side by side for about 65 km.
  const along = (y: number) => Array.from({ length: 71 }, (_, i) => `${i * 10},${y}`).join(" ");
  const { pack } = town([
    { line: along(0), tags: { highway: "residential", maxspeed: "110" } },
    { line: along(1), tags: { highway: "tertiary", maxspeed: "60" } },
    ...Array.from({ length: 71 }, (_, i) => street(`${i * 10},0 ${i * 10},1`)),
  ]);
  const route = findRoute(pack, place(1, 0), place(699, 0), "driving") as Route;
  assert.equal(route.ok, true);
  const middle = route.points[Math.floor(route.points.length / 2)];
  assert.equal(Math.round((middle[0] - CORNER.latitude) / STEP), 1);
});

test("says how far each person is from the route", () => {
  const { pack } = town(LOOP);
  const route = findRoute(pack, place(-1, 0), place(3, -5), "driving") as Route;
  assert.equal(trace(route), "-1,0 0,0 1,0 2,0 3,0");
  assert.ok(route.gaps.from < 1, `${route.gaps.from}`);
  assert.ok(Math.abs(route.gaps.to - 5 * 111.2) < 3, `${route.gaps.to}`);
});

// A block with a side street, 1,1 to 1,3, that cars can get out of but not into.
const BLOCK = [
  street("0,0 1,0"), street("1,0 2,0"), street("2,0 2,1"), street("2,1 1,1"),
  street("1,1 0,1"), street("0,1 0,0"), street("1,0 1,1"),
];

test("a drive ends at the nearest road that can be reached, not one that cannot", () => {
  const oneWayOut = [...BLOCK, street("1,3 1,1", { oneway: "yes" })];
  const { pack } = town(oneWayOut, { minNetwork: 4 });
  const route = findRoute(pack, place(0.5, 0), place(1.1, 2), "driving");
  assert.equal(trace(route).split(" ").at(-1), "1.1,1");
});

test("a road shut off by turn bans is treated the same way", () => {
  const roads = [...BLOCK, street("1,1 1,3")];
  const { ref } = town(roads);
  const bans = [3, 4, 6].map((fromWay) => ({ fromWay, via: ref("1,1"), toWay: 7, only: false }));
  const { pack } = town(roads, { bans, minNetwork: 4 });
  const route = findRoute(pack, place(0.5, 0), place(1.1, 2), "driving");
  assert.equal(trace(route).split(" ").at(-1), "1.1,1");
});

test("a road between two bollards is no place to start a drive", () => {
  const roads = [...BLOCK, street("1,1 1,2"), street("1,2 1,4")];
  const { pack } = town(roads, { blocked: ["1,2", "1,4"], minNetwork: 4 });
  const route = findRoute(pack, place(1.1, 3), place(0.5, 0), "driving");
  assert.equal(trace(route).split(" ")[0], "1,2");
});

test("an ordinary dead end can still be reached and left", () => {
  const { pack } = town([...BLOCK, street("1,1 1,3")], { minNetwork: 4 });
  assert.equal(trace(findRoute(pack, place(0.5, 0), place(1, 2), "driving")).split(" ").at(-1), "1,2");
  assert.equal(trace(findRoute(pack, place(1, 2), place(0.5, 0), "driving")).split(" ")[0], "1,2");
});

test("a few streets joined to nothing else are passed over for the nearest real road", () => {
  const cutOff = [street("0,3 1,3"), street("1,3 1,4"), street("1,4 0,3")];
  const { pack } = town([...BLOCK, ...cutOff], { minNetwork: 3 });
  const route = findRoute(pack, place(0.5, 0), place(0.6, 3), "driving");
  assert.equal(trace(route).split(" ").at(-1), "0.6,1");
});
