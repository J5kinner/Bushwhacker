/**
 * Turns an OpenStreetMap extract into the road data file used for routes.
 *
 *   node scripts/build-road-graph.mjs <extract.osm.pbf> <output.bin>
 *
 * The extract comes from https://download.geofabrik.de (Australia, New South
 * Wales). Map data © OpenStreetMap contributors, under the ODbL.
 */
import { writeFileSync } from "node:fs";
import { buildRoadPack } from "../lib/road-pack.ts";
import { blocksCars, roadUse } from "../lib/road-rules.ts";
import { readPbf } from "./osm-pbf.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("Usage: node scripts/build-road-graph.mjs <extract.osm.pbf> <output.bin>");
  process.exit(1);
}

const started = performance.now();
const log = (text) => console.log(`${((performance.now() - started) / 1000).toFixed(1)}s ${text}`);

const ways = [];
const bans = [];
readPbf(input, {
  way(id, tags, refs) {
    if (!tags.highway && tags.route !== "ferry") return;
    const use = roadUse(tags);
    if (use) ways.push({ id, refs: refs(), use });
  },
  relation(id, tags, members) {
    const kind = tags["restriction:motorcar"] ?? tags.restriction;
    if (tags.type !== "restriction" || !/^(no|only)_/.test(kind ?? "")) return;
    if (/motorcar|motor_vehicle/.test(tags.except ?? "")) return;
    const list = members();
    // A ban that runs through a road rather than one junction is rare, and left out.
    const via = list.filter((m) => m.role === "via");
    if (via.length !== 1 || via[0].type !== "node") return;
    for (const from of list.filter((m) => m.role === "from")) {
      for (const to of list.filter((m) => m.role === "to")) {
        bans.push({ fromWay: from.ref, via: via[0].ref, toWay: to.ref, only: kind.startsWith("only_") });
      }
    }
  },
});
log(`${ways.length} usable ways, ${bans.length} turn bans`);

// Swap OpenStreetMap's huge point numbers for small ones that index plain arrays.
let size = 0;
for (const way of ways) size += way.refs.length;
const every = new Float64Array(size);
let at = 0;
for (const way of ways) for (const ref of way.refs) every[at++] = ref;
every.sort();
let count = 0;
for (let i = 0; i < size; i++) if (i === 0 || every[i] !== every[i - 1]) every[count++] = every[i];
const ids = every.subarray(0, count);
const indexOf = (id) => {
  let low = 0;
  let high = count - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (ids[middle] === id) return middle;
    if (ids[middle] < id) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
};
for (const way of ways) way.refs = way.refs.map(indexOf);
for (const ban of bans) ban.via = indexOf(ban.via);

const lat = new Float64Array(count).fill(NaN);
const lon = new Float64Array(count);
const signals = new Uint8Array(count);
const blocked = new Uint8Array(count);
readPbf(input, {
  point(id, pointLat, pointLon, tags) {
    const i = indexOf(id);
    if (i < 0) return;
    lat[i] = pointLat;
    lon[i] = pointLon;
    if (!tags) return;
    if (tags.highway === "traffic_signals") signals[i] = 1;
    if (blocksCars(tags)) blocked[i] = 1;
  },
});
log(`${count} points`);

const pack = buildRoadPack({
  ways,
  bans: bans.filter((ban) => ban.via >= 0),
  position: (i) => (Number.isNaN(lat[i]) ? null : [lat[i], lon[i]]),
  hasSignals: (i) => signals[i] === 1,
  blocksCars: (i) => blocked[i] === 1,
});
writeFileSync(output, pack);
log(`${output}: ${(pack.length / 1e6).toFixed(1)} MB`);
