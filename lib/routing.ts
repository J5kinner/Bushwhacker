/**
 * The quickest way between two people, by car or on foot, worked out from our
 * own road data. No outside service is asked (see ADR 0018).
 *
 * The search is A* over stretches of road rather than junctions, because whether
 * a turn is allowed depends on which road you arrived by.
 */
import type { Coordinates } from "./proximity.ts";
import {
  CAR, FOOT, NO_CARS, SIGNALS,
  metresBetween, squareKey, SQUARES_PER_DEGREE,
  type Exits, type ModeFlag, type RoadPack, type Shape,
} from "./road-pack.ts";

export type TravelMode = "driving" | "walking";

export interface Route {
  ok: true;
  /** Latitude, longitude pairs from one person's nearest road to the other's. */
  points: [number, number][];
  metres: number;
  seconds: number;
  /** Straight-line metres from each person to the route, not counted in `metres`. */
  gaps: { from: number; to: number };
}
export type NoRoute = { ok: false; reason: "outside-area" | "too-far" | "no-route" };

const WALK_KMH = 4.6;
/** Faster than any stored speed, so the estimate of what is left is never too high. */
const TOP_KMH = 105;
const SIGNAL_SECONDS = 7;
const MAX_WALK_M = 40_000;
/** Beyond this a drive uses only main roads, except near each end. */
const SHORT_DRIVE_M = 40_000;
const LOCAL_ROADS_M = 15_000;
/** How far from a road someone can be: first a close look, then a wider one. */
const SNAP_REACH_M = [250, 2_000];

const METRES_PER_DEGREE = 111_195;

interface Snap {
  shape: Shape;
  at: [number, number];
  /** Index of the line segment the point falls on. */
  segment: number;
  fromStart: number;
  length: number;
}

/** The closest usable road to a position, and where along it. */
function snap(pack: RoadPack, from: Coordinates, flag: ModeFlag): Snap | null {
  const { latitude, longitude } = from;
  const shrink = Math.cos((latitude * Math.PI) / 180);

  for (const reach of SNAP_REACH_M) {
    const dLat = reach / METRES_PER_DEGREE;
    const dLon = dLat / shrink;
    const keys = new Set<number>();
    const step = 1 / SQUARES_PER_DEGREE;
    // One square further out as well: a road is filed under the square it starts in.
    for (let lat = latitude - dLat - step / 2; lat <= latitude + dLat + step / 2; lat += step / 4) {
      for (let lon = longitude - dLon - step / 2; lon <= longitude + dLon + step / 2; lon += step / 4) {
        keys.add(squareKey(lat, lon));
      }
    }

    let best: { shape: Shape; segment: number; t: number } | null = null;
    let nearest = reach * reach;
    for (const key of keys) {
      for (const shape of pack.atKey(key)?.shapes() ?? []) {
        if (!(shape.flags & flag)) continue;
        const { line } = shape;
        for (let i = 0; i + 3 < line.length; i += 2) {
          const ax = (line[i + 1] - longitude) * METRES_PER_DEGREE * shrink;
          const ay = (line[i] - latitude) * METRES_PER_DEGREE;
          const bx = (line[i + 3] - longitude) * METRES_PER_DEGREE * shrink - ax;
          const by = (line[i + 2] - latitude) * METRES_PER_DEGREE - ay;
          const size = bx * bx + by * by;
          const t = size ? Math.min(1, Math.max(0, -(ax * bx + ay * by) / size)) : 0;
          const x = ax + t * bx;
          const y = ay + t * by;
          if (x * x + y * y < nearest) {
            nearest = x * x + y * y;
            best = { shape, segment: i / 2, t };
          }
        }
      }
    }
    if (!best) continue;

    const { shape, segment, t } = best;
    let length = 0;
    let fromStart = 0;
    for (let i = 0; i + 3 < shape.line.length; i += 2) {
      const metres = metresBetween(shape.line[i], shape.line[i + 1], shape.line[i + 2], shape.line[i + 3]);
      if (i / 2 < segment) fromStart += metres;
      if (i / 2 === segment) fromStart += metres * t;
      length += metres;
    }
    const i = segment * 2;
    const at: [number, number] = [
      shape.line[i] + t * (shape.line[i + 2] - shape.line[i]),
      shape.line[i + 1] + t * (shape.line[i + 3] - shape.line[i + 1]),
    ];
    return { shape, at, segment, fromStart, length };
  }
  return null;
}

/** A smallest-first queue of numbered items. */
class Queue {
  private readonly costs: number[] = [];
  private readonly items: number[] = [];
  get size() {
    return this.items.length;
  }
  push(cost: number, item: number) {
    let i = this.items.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.costs[parent] <= cost) break;
      this.costs[i] = this.costs[parent];
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.costs[i] = cost;
    this.items[i] = item;
  }
  pop(): number {
    const top = this.items[0];
    const cost = this.costs.pop()!;
    const item = this.items.pop()!;
    const size = this.items.length;
    if (size) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= size) break;
        if (child + 1 < size && this.costs[child + 1] < this.costs[child]) child++;
        if (this.costs[child] >= cost) break;
        this.costs[i] = this.costs[child];
        this.items[i] = this.items[child];
        i = child;
      }
      this.costs[i] = cost;
      this.items[i] = item;
    }
    return top;
  }
}

const NONE = 0xffffffff;
const GOAL = -1;

interface Found {
  /** Exits taken, in order, from the road you start on to the one before the end. */
  codes: number[];
  /** Whether the last road is entered from its far end. */
  goalReversed: boolean;
  seconds: number;
}

function search(
  pack: RoadPack,
  start: Snap,
  goal: Snap,
  flag: ModeFlag,
  localEverywhere: boolean,
): Found | null {
  const driving = flag === CAR;
  const secondsFor = (metres: number, kmh: number) => (metres * 3.6) / (driving ? kmh : WALK_KMH);
  const topKmh = driving ? TOP_KMH : WALK_KMH;
  const goalCode = goal.shape.id * 2;

  // Best known time and previous exit for each exit reached, kept per square.
  const progress = new Map<number, { best: Float64Array; from: Uint32Array; closed: Uint8Array }>();
  const progressAt = (index: number) => {
    let p = progress.get(index);
    if (!p) {
      const size = pack.squares[index].exitCount;
      p = {
        best: new Float64Array(size).fill(Infinity),
        from: new Uint32Array(size).fill(NONE),
        closed: new Uint8Array(size),
      };
      progress.set(index, p);
    }
    return p;
  };
  const exitAt = (index: number, i: number): [Exits, number] => {
    const square = pack.squares[index];
    return i < square.mainExits ? [square.main(), i] : [square.local(), i - square.mainExits];
  };

  const queue = new Queue();
  let goalSeconds = Infinity;
  let goalFrom = NONE;
  let goalReversed = false;
  const offerGoal = (seconds: number, from: number, reversed: boolean) => {
    if (seconds >= goalSeconds) return;
    goalSeconds = seconds;
    goalFrom = from;
    goalReversed = reversed;
    queue.push(seconds, GOAL);
  };

  const estimate = (point: number) => {
    const square = pack.squares[pack.ofPoint(point)];
    const { lat, lon } = square.points();
    const p = point - square.firstPoint;
    return secondsFor(metresBetween(lat[p], lon[p], goal.at[0], goal.at[1]) * 0.999, topKmh);
  };
  const offer = (index: number, i: number, to: number, seconds: number, from: number) => {
    const p = progressAt(index);
    if (p.closed[i] || seconds >= p.best[i]) return;
    p.best[i] = seconds;
    p.from[i] = from;
    queue.push(seconds + estimate(to), pack.squares[index].firstExit + i);
  };

  /** Visit every exit of a point that this traveller may take. */
  const leave = (point: number, visit: (index: number, i: number, exits: Exits, e: number) => void) => {
    const index = pack.ofPoint(point);
    const square = pack.squares[index];
    const p = point - square.firstPoint;
    const { lat, lon } = square.points();
    const near = (s: Snap) => metresBetween(lat[p], lon[p], s.at[0], s.at[1]) < LOCAL_ROADS_M;
    const layers: [Exits, number][] = [[square.main(), 0]];
    if (localEverywhere || near(start) || near(goal)) layers.push([square.local(), square.mainExits]);
    for (const [exits, base] of layers) {
      for (let e = exits.start[p]; e < exits.start[p + 1]; e++) {
        if (exits.flags[e] & flag) visit(index, base + e, exits, e);
      }
    }
  };

  // Set off both ways along the first road, where that is allowed.
  for (const reversed of [false, true]) {
    const code = start.shape.id * 2 + (reversed ? 1 : 0);
    const from = reversed ? start.shape.b : start.shape.a;
    leave(from, (index, i, exits, e) => {
      if (exits.code[e] !== code) return;
      const share = (reversed ? start.fromStart : start.length - start.fromStart) / (start.length || 1);
      offer(index, i, exits.to[e], secondsFor(exits.metres[e] * share, exits.kmh[e]), NONE);
      if (start.shape.id !== goal.shape.id) return;
      const ahead = (goal.fromStart - start.fromStart) * (reversed ? -1 : 1);
      if (ahead >= 0) offerGoal(secondsFor(ahead, exits.kmh[e]), NONE, reversed);
    });
  }

  while (queue.size) {
    const item = queue.pop();
    if (item === GOAL) {
      const codes: number[] = [];
      for (let exit = goalFrom; exit !== NONE; ) {
        const index = pack.ofExit(exit);
        const i = exit - pack.squares[index].firstExit;
        const [exits, e] = exitAt(index, i);
        codes.push(exits.code[e]);
        exit = progressAt(index).from[i];
      }
      return { codes: codes.reverse(), goalReversed, seconds: goalSeconds };
    }

    const index = pack.ofExit(item);
    const i = item - pack.squares[index].firstExit;
    const here = progressAt(index);
    if (here.closed[i]) continue;
    here.closed[i] = 1;

    const [arrived, a] = exitAt(index, i);
    const point = arrived.to[a];
    const stretch = arrived.code[a] >> 1;
    let seconds = here.best[i];
    let bans: [number, number][] | undefined;
    if (driving) {
      const square = pack.squares[pack.ofPoint(point)];
      const points = square.points();
      const flags = points.flags[point - square.firstPoint];
      if (flags & NO_CARS) continue;
      if (flags & SIGNALS) seconds += SIGNAL_SECONDS;
      bans = points.bans.get(point - square.firstPoint);
    }

    leave(point, (nextIndex, next, exits, e) => {
      const onto = exits.code[e] >> 1;
      if (onto === stretch) return; // No U-turns.
      if (bans?.some(([from, to]) => from === stretch && to === onto)) return;
      if (onto === goal.shape.id) {
        const reversed = exits.code[e] !== goalCode;
        const metres = reversed ? goal.length - goal.fromStart : goal.fromStart;
        offerGoal(seconds + secondsFor(metres, exits.kmh[e]), item, reversed);
      }
      offer(nextIndex, next, exits.to[e], seconds + secondsFor(exits.metres[e], exits.kmh[e]), item);
    });
  }
  return null;
}

/** The line of a stretch, in the direction travelled. */
function lineOf(pack: RoadPack, code: number): [number, number][] {
  const square = pack.squares[pack.ofStretch(code >> 1)];
  const { line } = square.shapes()[(code >> 1) - square.firstStretch];
  const points: [number, number][] = [];
  for (let i = 0; i < line.length; i += 2) points.push([line[i], line[i + 1]]);
  return code & 1 ? points.reverse() : points;
}

/** The part of the first or last road that is actually travelled. */
function partial(pack: RoadPack, snap: Snap, code: number, end: "leaving" | "arriving") {
  const line = lineOf(pack, code);
  const reversed = (code & 1) === 1;
  const before = reversed ? line.length - 2 - snap.segment : snap.segment;
  return end === "leaving"
    ? [snap.at, ...line.slice(before + 1)]
    : [...line.slice(0, before + 1), snap.at];
}

export function findRoute(
  pack: RoadPack,
  from: Coordinates,
  to: Coordinates,
  mode: TravelMode,
): Route | NoRoute {
  const flag = mode === "driving" ? CAR : FOOT;
  const apart = metresBetween(from.latitude, from.longitude, to.latitude, to.longitude);
  if (flag === FOOT && apart > MAX_WALK_M) return { ok: false, reason: "too-far" };

  const start = snap(pack, from, flag);
  const goal = snap(pack, to, flag);
  if (!start || !goal) return { ok: false, reason: "outside-area" };

  const everyRoad = flag === FOOT || apart <= SHORT_DRIVE_M;
  const found =
    search(pack, start, goal, flag, everyRoad) ??
    // Somewhere the main roads do not reach: look again using every road.
    (everyRoad ? null : search(pack, start, goal, flag, true));
  if (!found) return { ok: false, reason: "no-route" };

  const goalCode = goal.shape.id * 2 + (found.goalReversed ? 1 : 0);
  const points: [number, number][] = [];
  if (found.codes.length === 0) {
    // Both on one road: just the piece between them.
    const line = lineOf(pack, goalCode);
    const place = (s: Snap) => (found.goalReversed ? line.length - 2 - s.segment : s.segment);
    points.push(start.at, ...line.slice(place(start) + 1, place(goal) + 1), goal.at);
  } else {
    points.push(...partial(pack, start, found.codes[0], "leaving"));
    for (const code of found.codes.slice(1)) points.push(...lineOf(pack, code).slice(1));
    points.push(...partial(pack, goal, goalCode, "arriving").slice(1));
  }

  let metres = 0;
  for (let i = 1; i < points.length; i++) {
    metres += metresBetween(...points[i - 1], ...points[i]);
  }
  const gap = (person: Coordinates, s: Snap) =>
    metresBetween(person.latitude, person.longitude, s.at[0], s.at[1]);
  return {
    ok: true,
    points,
    metres,
    seconds: found.seconds,
    gaps: { from: gap(from, start), to: gap(to, goal) },
  };
}
