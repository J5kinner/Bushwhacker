/**
 * The road data file: every NSW road, cut into small squares.
 *
 * A route only reads the squares it passes through. Within a square, main roads
 * are kept apart from local ones, so a long trip can cross the state without
 * reading every back street on the way.
 *
 * Numbers in a square are columns of variable-length integers, then deflated.
 * Points are identified by one number across the whole file, given out square by
 * square, so the square a point belongs to can be found from its number alone.
 */
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { RoadUse } from "./road-rules.ts";

export const SQUARES_PER_DEGREE = 10;
/** Coordinates are stored as whole hundred-thousandths of a degree, about a metre. */
export const SCALE = 1e5;
const MAGIC = 0x48535244; // "HSRD"

export const CAR = 1;
export const FOOT = 2;
export type ModeFlag = typeof CAR | typeof FOOT;

export const SIGNALS = 1;
export const NO_CARS = 2;

/** Networks with fewer points than this are cut-off fragments nobody can route out of. */
const MIN_NETWORK = 40;
/** Longer stretches are cut, so a road is always stored near where it runs. */
const MAX_STRETCH_M = 4_000;

export interface SourceWay {
  id: number;
  refs: number[];
  use: RoadUse;
}
export interface SourceBan {
  fromWay: number;
  via: number;
  toWay: number;
  /** True for "only this turn", false for "not this turn". */
  only: boolean;
}
export interface RoadSource {
  ways: SourceWay[];
  bans: SourceBan[];
  /** Latitude and longitude in degrees, or null when the point is missing. */
  position(ref: number): [number, number] | null;
  hasSignals(ref: number): boolean;
  blocksCars(ref: number): boolean;
}

// ---------------------------------------------------------------- numbers

class Writer {
  private buffer = new Uint8Array(1024);
  private length = 0;

  unsigned(value: number) {
    if (this.length + 8 > this.buffer.length) {
      const bigger = new Uint8Array(this.buffer.length * 2);
      bigger.set(this.buffer);
      this.buffer = bigger;
    }
    while (value >= 128) {
      this.buffer[this.length++] = (value % 128) | 128;
      value = Math.floor(value / 128);
    }
    this.buffer[this.length++] = value;
  }
  signed(value: number) {
    this.unsigned(value < 0 ? -value * 2 - 1 : value * 2);
  }
  done(): Uint8Array {
    return deflateRawSync(this.buffer.subarray(0, this.length), { level: 9 });
  }
}

class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  unsigned(): number {
    let byte = this.bytes[this.at++];
    if (byte < 128) return byte;
    let value = byte & 127;
    let scale = 128;
    do {
      byte = this.bytes[this.at++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte >= 128);
    return value;
  }
  signed(): number {
    const value = this.unsigned();
    return value % 2 ? -(value + 1) / 2 : value / 2;
  }
}

const RADIANS = Math.PI / 180;

/** Metres between two points in degrees. */
export function metresBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const sinLat = Math.sin(((lat2 - lat1) * RADIANS) / 2);
  const sinLon = Math.sin(((lon2 - lon1) * RADIANS) / 2);
  const h =
    sinLat * sinLat +
    Math.cos(lat1 * RADIANS) * Math.cos(lat2 * RADIANS) * sinLon * sinLon;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function squareKey(lat: number, lon: number): number {
  return (
    Math.floor((lat + 90) * SQUARES_PER_DEGREE) * 10_000 +
    Math.floor((lon + 180) * SQUARES_PER_DEGREE)
  );
}

// ---------------------------------------------------------------- building

interface Stretch {
  a: number;
  b: number;
  way: number;
  refs: number[];
  metres: number;
  forward: boolean;
  backward: boolean;
  foot: boolean;
  kmh: number;
  main: boolean;
  /** Whether a drive or walk may start or end here, not only pass through. */
  carEnds: boolean;
  footEnds: boolean;
}

/** Turns a driver may not make at a point, as "from this stretch, not onto that one". */
type Bans = Map<number, [Stretch, Stretch][]>;

/** Lists numbered items by the point they belong to; -1 leaves an item out. */
function byPoint(pointCount: number, itemCount: number, pointOf: (item: number) => number) {
  const start = new Uint32Array(pointCount + 1);
  for (let i = 0; i < itemCount; i++) if (pointOf(i) >= 0) start[pointOf(i) + 1]++;
  for (let p = 0; p < pointCount; p++) start[p + 1] += start[p];
  const next = start.slice();
  const items = new Uint32Array(start[pointCount]);
  for (let i = 0; i < itemCount; i++) if (pointOf(i) >= 0) items[next[pointOf(i)]++] = i;
  return { start, items };
}

/** Names the network each point is in by one of its points, ignoring direction. */
function networks(pointCount: number, stretches: Stretch[], uses: (s: Stretch) => boolean) {
  const parent = Uint32Array.from({ length: pointCount }, (_, i) => i);
  const rootOf = (point: number) => {
    while (parent[point] !== point) point = parent[point] = parent[parent[point]];
    return point;
  };
  for (const s of stretches) if (uses(s)) parent[rootOf(s.a)] = rootOf(s.b);
  return rootOf;
}

/** Closes paths in networks too small to be worth walking. */
function trimWalks(pointCount: number, stretches: Stretch[], minNetwork: number) {
  const rootOf = networks(pointCount, stretches, (s) => s.foot);
  const size = new Uint32Array(pointCount);
  for (let p = 0; p < pointCount; p++) size[rootOf(p)]++;
  for (const s of stretches) s.foot = s.footEnds = s.foot && size[rootOf(s.a)] >= minNetwork;
}

/**
 * Closes roads no drive can use, and stops drives starting or ending on roads
 * that can be left but not reached, or reached but not left.
 *
 * Follows the same rules as the search: one-way streets, bollards, banned turns
 * and no U-turns. Each stretch is therefore two items, one per direction,
 * numbered as in the file: its number doubled, plus one when backwards.
 */
function trimDrives(
  pointCount: number,
  stretches: Stretch[],
  bans: Bans,
  isBlocked: (point: number) => boolean,
  minNetwork: number,
) {
  const count = stretches.length * 2;
  const open = (d: number) => (d & 1 ? stretches[d >> 1].backward : stretches[d >> 1].forward);
  const startOf = (d: number) => (d & 1 ? stretches[d >> 1].b : stretches[d >> 1].a);
  const endOf = (d: number) => (d & 1 ? stretches[d >> 1].a : stretches[d >> 1].b);
  const leaving = byPoint(pointCount, count, (d) => (open(d) ? startOf(d) : -1));
  const arriving = byPoint(pointCount, count, (d) => (open(d) ? endOf(d) : -1));

  const allowed = (point: number, from: number, to: number) =>
    from >> 1 !== to >> 1 &&
    !isBlocked(point) &&
    !bans.get(point)?.some(([a, b]) => a === stretches[from >> 1] && b === stretches[to >> 1]);

  /** Marks everything that can be driven to from the seeds, or that can drive to them. */
  const flood = (seeds: number[], backwards: boolean, seen: Uint8Array) => {
    const reached = seeds.filter((d) => !seen[d]);
    for (const d of reached) seen[d] = 1;
    const side = backwards ? arriving : leaving;
    for (let r = 0; r < reached.length; r++) {
      const d = reached[r];
      const point = backwards ? startOf(d) : endOf(d);
      for (let i = side.start[point]; i < side.start[point + 1]; i++) {
        const next = side.items[i];
        if (seen[next] || !(backwards ? allowed(point, next, d) : allowed(point, d, next))) continue;
        seen[next] = 1;
        reached.push(next);
      }
    }
    return reached;
  };

  // Kosaraju's algorithm, without recursion, finds groups where every road can
  // reach every other: note the finishing order one way, then flood the other way.
  const order: number[] = [];
  const seen = new Uint8Array(count);
  const cursor = new Uint32Array(count);
  for (let root = 0; root < count; root++) {
    if (seen[root] || !open(root)) continue;
    seen[root] = 1;
    const stack = [root];
    while (stack.length) {
      const d = stack[stack.length - 1];
      const point = endOf(d);
      const i = leaving.start[point] + cursor[d]++;
      if (i >= leaving.start[point + 1]) {
        order.push(d);
        stack.pop();
      } else if (!seen[leaving.items[i]] && allowed(point, d, leaving.items[i])) {
        seen[leaving.items[i]] = 1;
        stack.push(leaving.items[i]);
      }
    }
  }

  // The largest group of each separate network, such as the mainland or an island.
  const rootOf = networks(pointCount, stretches, (s) => s.forward || s.backward);
  const largest = new Map<number, number[]>();
  const grouped = new Uint8Array(count);
  for (let i = order.length - 1; i >= 0; i--) {
    if (grouped[order[i]]) continue;
    const group = flood([order[i]], true, grouped);
    const root = rootOf(startOf(order[i]));
    // A two-way road is in the group twice, once per direction.
    if (group.length >= minNetwork * 2 && group.length > (largest.get(root)?.length ?? 0)) {
      largest.set(root, group);
    }
  }

  const reachable = new Uint8Array(count);
  const escapable = new Uint8Array(count);
  for (const group of largest.values()) {
    flood(group, false, reachable);
    flood(group, true, escapable);
  }
  stretches.forEach((s, i) => {
    const [ahead, back] = [i * 2, i * 2 + 1];
    s.carEnds = Boolean((reachable[ahead] || reachable[back]) && (escapable[ahead] || escapable[back]));
    s.forward &&= Boolean(reachable[ahead] || escapable[ahead]);
    s.backward &&= Boolean(reachable[back] || escapable[back]);
  });
}

/** Turn mapped ways into the road data file. A `minNetwork` of 0 keeps every fragment. */
export function buildRoadPack(source: RoadSource, minNetwork = MIN_NETWORK): Uint8Array {
  // A point is a junction, a road's end, or somewhere a driver must stop or turn back.
  const uses = new Map<number, number>();
  for (const way of source.ways) {
    way.refs.forEach((ref, i) => {
      const end = i === 0 || i === way.refs.length - 1;
      uses.set(ref, (uses.get(ref) ?? 0) + (end ? 2 : 1));
    });
  }
  const isPoint = (ref: number) =>
    uses.get(ref)! > 1 || source.hasSignals(ref) || source.blocksCars(ref);

  const refs: number[] = [];
  const numberOf = new Map<number, number>();
  const point = (ref: number) => {
    let n = numberOf.get(ref);
    if (n === undefined) {
      n = refs.length;
      numberOf.set(ref, n);
      refs.push(ref);
    }
    return n;
  };

  let stretches: Stretch[] = [];
  for (const way of source.ways) {
    // A way running off the edge of the extract has missing points: keep the parts inside.
    let run: number[] = [];
    let metres = 0;
    const finish = () => {
      if (run.length > 1 && metres > 0) {
        stretches.push({
          a: point(run[0]),
          b: point(run[run.length - 1]),
          way: way.id,
          refs: run,
          metres,
          forward: way.use.carForward,
          backward: way.use.carBackward,
          foot: way.use.foot,
          kmh: way.use.carKmh,
          main: way.use.main,
          carEnds: way.use.carForward || way.use.carBackward,
          footEnds: way.use.foot,
        });
      }
    };
    for (const ref of way.refs) {
      const here = source.position(ref);
      if (!here) {
        finish();
        run = [];
        metres = 0;
        continue;
      }
      if (run.length) {
        const last = source.position(run[run.length - 1])!;
        metres += metresBetween(last[0], last[1], here[0], here[1]);
      }
      run.push(ref);
      if (run.length > 1 && (isPoint(ref) || metres > MAX_STRETCH_M)) {
        finish();
        run = [ref];
        metres = 0;
      }
    }
    finish();
  }

  // Spell every banned turn out as "from this stretch, not onto that one".
  const touching = new Map<number, Stretch[]>();
  const viaPoints = new Set(source.bans.map((b) => numberOf.get(b.via)));
  for (const s of stretches) {
    for (const end of new Set([s.a, s.b])) {
      if (viaPoints.has(end)) touching.set(end, [...(touching.get(end) ?? []), s]);
    }
  }
  const bans: Bans = new Map();
  for (const ban of source.bans) {
    const via = numberOf.get(ban.via);
    const here = via === undefined ? undefined : touching.get(via);
    if (via === undefined || !here) continue;
    const from = here.filter((s) => s.way === ban.fromWay);
    const to = here.filter((s) => s.way === ban.toWay);
    // A way that carries on through the junction leaves it unclear which side is meant.
    if (from.length !== 1 || to.length === 0) continue;
    const blocked = ban.only ? here.filter((s) => !to.includes(s) && s !== from[0]) : to;
    bans.set(via, [...(bans.get(via) ?? []), ...blocked.map((s): [Stretch, Stretch] => [from[0], s])]);
  }

  if (minNetwork) {
    trimDrives(refs.length, stretches, bans, (p) => source.blocksCars(refs[p]), minNetwork);
    trimWalks(refs.length, stretches, minNetwork);
    stretches = stretches.filter((s) => s.forward || s.backward || s.foot);
  }

  // Renumber points square by square.
  const key = (n: number) => squareKey(...source.position(refs[n])!);
  const used = [...new Set(stretches.flatMap((s) => [s.a, s.b]))];
  const keyed = used.map((n) => [key(n), n] as const).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const renumber = new Map(keyed.map(([, n], i) => [n, i]));
  const pointRefs = keyed.map(([, n]) => refs[n]);
  for (const s of stretches) {
    s.a = renumber.get(s.a)!;
    s.b = renumber.get(s.b)!;
  }
  stretches.sort((x, y) => x.a - y.a || x.b - y.b);
  const stretchNumber = new Map(stretches.map((s, i) => [s, i]));

  // Each stretch is listed at both ends; `code` is its number doubled, plus one when backwards.
  type Exit = { to: number; code: number; flags: number; s: Stretch };
  const exits: Exit[][] = pointRefs.map(() => []);
  stretches.forEach((s, i) => {
    const foot = s.foot ? FOOT : 0;
    const forward = (s.forward ? CAR : 0) | foot;
    const backward = (s.backward ? CAR : 0) | foot;
    if (forward) exits[s.a].push({ to: s.b, code: i * 2, flags: forward, s });
    if (backward) exits[s.b].push({ to: s.a, code: i * 2 + 1, flags: backward, s });
  });

  // Write the squares.
  const parts: Uint8Array[] = [];
  let offset = 0;
  const header = new Writer();
  const add = (writer: Writer) => {
    const bytes = writer.done();
    parts.push(bytes);
    offset += bytes.length;
    header.unsigned(bytes.length);
  };
  const whole = (degrees: number) => Math.round(degrees * SCALE);

  const squares: { key: number; first: number; count: number }[] = [];
  keyed.forEach(([k], i) => {
    const last = squares[squares.length - 1];
    if (last?.key === k) last.count++;
    else squares.push({ key: k, first: i, count: 1 });
  });

  header.unsigned(squares.length);
  let stretchAt = 0;
  let previousKey = 0;
  for (const square of squares) {
    const end = square.first + square.count;
    const points = new Writer();
    let lat = 0;
    let lon = 0;
    for (let p = square.first; p < end; p++) {
      const at = source.position(pointRefs[p])!;
      points.signed(whole(at[0]) - lat);
      points.signed(whole(at[1]) - lon);
      lat = whole(at[0]);
      lon = whole(at[1]);
      points.unsigned(
        (source.hasSignals(pointRefs[p]) ? SIGNALS : 0) |
          (source.blocksCars(pointRefs[p]) ? NO_CARS : 0),
      );
      const list = (bans.get(keyed[p][1]) ?? [])
        .map((pair) => pair.map((s) => stretchNumber.get(s)))
        .filter((pair): pair is number[] => !pair.includes(undefined));
      points.unsigned(list.length);
      for (const [from, to] of list) {
        points.unsigned(from);
        points.unsigned(to);
      }
    }

    const layer = (main: boolean) => {
      const writer = new Writer();
      let count = 0;
      for (let p = square.first; p < end; p++) {
        const list = exits[p].filter((e) => e.s.main === main);
        count += list.length;
        writer.unsigned(list.length);
        for (const exit of list) {
          writer.signed(exit.to - p);
          writer.signed(exit.code - stretchAt * 2);
          writer.unsigned(Math.max(1, Math.round(exit.s.metres * 10)));
          writer.unsigned(exit.s.kmh);
          writer.unsigned(exit.flags);
        }
      }
      return { writer, count };
    };
    const main = layer(true);
    const local = layer(false);

    const shapes = new Writer();
    const firstStretch = stretchAt;
    while (stretchAt < stretches.length && stretches[stretchAt].a < end) {
      const s = stretches[stretchAt++];
      shapes.unsigned(s.a - square.first);
      shapes.signed(s.b - s.a);
      shapes.unsigned((s.carEnds ? CAR : 0) | (s.footEnds ? FOOT : 0));
      shapes.unsigned(s.refs.length);
      let before: number[] = [square.key, 0];
      s.refs.forEach((ref, i) => {
        const at = source.position(ref)!;
        const now = [whole(at[0]), whole(at[1])];
        shapes.signed(now[0] - (i ? before[0] : 0));
        shapes.signed(now[1] - (i ? before[1] : 0));
        before = now;
      });
    }

    header.unsigned(square.key - previousKey);
    previousKey = square.key;
    header.unsigned(square.count);
    header.unsigned(main.count);
    header.unsigned(local.count);
    header.unsigned(stretchAt - firstStretch);
    add(points);
    add(main.writer);
    add(local.writer);
    add(shapes);
  }

  const head = header.done();
  const pack = new Uint8Array(8 + head.length + offset);
  const view = new DataView(pack.buffer);
  view.setUint32(0, MAGIC);
  view.setUint32(4, head.length);
  pack.set(head, 8);
  let at = 8 + head.length;
  for (const part of parts) {
    pack.set(part, at);
    at += part.length;
  }
  return pack;
}

// ---------------------------------------------------------------- reading

export interface Points {
  lat: Float64Array;
  lon: Float64Array;
  flags: Uint8Array;
  /** Banned turns at a point, as stretch number pairs. */
  bans: Map<number, [number, number][]>;
}
export interface Exits {
  start: Uint32Array;
  to: Uint32Array;
  code: Uint32Array;
  metres: Float64Array;
  kmh: Uint8Array;
  flags: Uint8Array;
}
export interface Shape {
  /** Number of the stretch across the whole file. */
  id: number;
  a: number;
  b: number;
  /** Who may start or end here; passing through is up to the exits. */
  flags: number;
  /** Latitude, longitude pairs in degrees. */
  line: Float64Array;
}

export interface Square {
  firstPoint: number;
  pointCount: number;
  firstExit: number;
  mainExits: number;
  exitCount: number;
  firstStretch: number;
  points(): Points;
  main(): Exits;
  local(): Exits;
  shapes(): Shape[];
}

export type ReadBytes = (offset: number, length: number) => Uint8Array;

/** The last square whose `first` number is not past `n`. */
function find(starts: Uint32Array, n: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= n) low = middle;
    else high = middle - 1;
  }
  return low;
}

export class RoadPack {
  readonly squares: Square[] = [];
  private readonly byKey = new Map<number, Square>();
  private readonly pointStarts: Uint32Array;
  private readonly exitStarts: Uint32Array;
  private readonly stretchStarts: Uint32Array;
  private readonly read: ReadBytes;

  constructor(read: ReadBytes) {
    this.read = read;
    const intro = read(0, 8);
    const view = new DataView(intro.buffer, intro.byteOffset, 8);
    if (view.getUint32(0) !== MAGIC) throw new Error("Not a road data file");
    const headLength = view.getUint32(4);
    const head = new Reader(inflateRawSync(read(8, headLength)));

    let offset = 8 + headLength;
    let key = 0;
    let firstPoint = 0;
    let firstExit = 0;
    let firstStretch = 0;
    const total = head.unsigned();
    for (let i = 0; i < total; i++) {
      key += head.unsigned();
      const pointCount = head.unsigned();
      const mainExits = head.unsigned();
      const localExits = head.unsigned();
      const stretchCount = head.unsigned();
      const at: [number, number][] = [];
      for (let part = 0; part < 4; part++) {
        const length = head.unsigned();
        at.push([offset, length]);
        offset += length;
      }
      const square = this.square(
        { firstPoint, pointCount, firstExit, mainExits, exitCount: mainExits + localExits, firstStretch },
        stretchCount,
        at,
      );
      this.squares.push(square);
      this.byKey.set(key, square);
      firstPoint += pointCount;
      firstExit += mainExits + localExits;
      firstStretch += stretchCount;
    }
    this.pointStarts = Uint32Array.from(this.squares, (s) => s.firstPoint);
    this.exitStarts = Uint32Array.from(this.squares, (s) => s.firstExit);
    this.stretchStarts = Uint32Array.from(this.squares, (s) => s.firstStretch);
  }

  atKey(key: number): Square | undefined {
    return this.byKey.get(key);
  }
  /** Position in `squares` of the square holding a point, exit or stretch. */
  ofPoint(n: number): number {
    return find(this.pointStarts, n);
  }
  ofExit(n: number): number {
    return find(this.exitStarts, n);
  }
  ofStretch(n: number): number {
    return find(this.stretchStarts, n);
  }

  private square(
    counts: Omit<Square, "points" | "main" | "local" | "shapes">,
    stretchCount: number,
    at: [number, number][],
  ): Square {
    // Read once, then keep: the roads near home are asked for again and again.
    const once = <T>(part: number, decode: (reader: Reader) => T) => {
      let value: T | undefined;
      return () => (value ??= decode(new Reader(inflateRawSync(this.read(...at[part])))));
    };
    const { firstPoint, pointCount, firstStretch } = counts;

    const exits = (count: number) => (reader: Reader): Exits => {
      const result: Exits = {
        start: new Uint32Array(pointCount + 1),
        to: new Uint32Array(count),
        code: new Uint32Array(count),
        metres: new Float64Array(count),
        kmh: new Uint8Array(count),
        flags: new Uint8Array(count),
      };
      let i = 0;
      for (let p = 0; p < pointCount; p++) {
        for (let left = reader.unsigned(); left > 0; left--, i++) {
          result.to[i] = firstPoint + p + reader.signed();
          result.code[i] = firstStretch * 2 + reader.signed();
          result.metres[i] = reader.unsigned() / 10;
          result.kmh[i] = reader.unsigned();
          result.flags[i] = reader.unsigned();
        }
        result.start[p + 1] = i;
      }
      return result;
    };

    return {
      ...counts,
      points: once(0, (reader) => {
        const points: Points = {
          lat: new Float64Array(pointCount),
          lon: new Float64Array(pointCount),
          flags: new Uint8Array(pointCount),
          bans: new Map(),
        };
        let lat = 0;
        let lon = 0;
        for (let p = 0; p < pointCount; p++) {
          points.lat[p] = (lat += reader.signed()) / SCALE;
          points.lon[p] = (lon += reader.signed()) / SCALE;
          points.flags[p] = reader.unsigned();
          const count = reader.unsigned();
          if (count) {
            points.bans.set(
              p,
              Array.from({ length: count }, () => [reader.unsigned(), reader.unsigned()]),
            );
          }
        }
        return points;
      }),
      main: once(1, exits(counts.mainExits)),
      local: once(2, exits(counts.exitCount - counts.mainExits)),
      shapes: once(3, (reader) =>
        Array.from({ length: stretchCount }, (_, i) => {
          const a = firstPoint + reader.unsigned();
          const b = a + reader.signed();
          const flags = reader.unsigned();
          const line = new Float64Array(reader.unsigned() * 2);
          let lat = 0;
          let lon = 0;
          for (let n = 0; n < line.length; n += 2) {
            line[n] = (lat += reader.signed()) / SCALE;
            line[n + 1] = (lon += reader.signed()) / SCALE;
          }
          return { id: firstStretch + i, a, b, flags, line };
        }),
      ),
    };
  }
}
