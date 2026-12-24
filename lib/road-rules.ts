/**
 * Who may use an OpenStreetMap way, and how fast.
 *
 * Pure tag reading, kept apart from the graph so the rules of the road can be
 * tested without a map. Used only when the road data is built.
 */
export type Tags = Record<string, string | undefined>;

export interface RoadUse {
  carForward: boolean;
  carBackward: boolean;
  foot: boolean;
  /** Realistic average speed, below the posted limit. Zero when cars may not use it. */
  carKmh: number;
  /** Part of the main-road network that long trips use between their two ends. */
  main: boolean;
}

/** Usual limit where none is mapped, and how much of a limit traffic-free driving achieves. */
const CAR_CLASSES: Record<string, { limit: number; factor: number; main: boolean }> = {
  motorway: { limit: 100, factor: 0.88, main: true },
  motorway_link: { limit: 70, factor: 0.8, main: true },
  trunk: { limit: 80, factor: 0.82, main: true },
  trunk_link: { limit: 60, factor: 0.7, main: true },
  primary: { limit: 60, factor: 0.8, main: true },
  primary_link: { limit: 50, factor: 0.7, main: true },
  secondary: { limit: 60, factor: 0.75, main: true },
  secondary_link: { limit: 50, factor: 0.7, main: true },
  tertiary: { limit: 50, factor: 0.75, main: true },
  tertiary_link: { limit: 50, factor: 0.7, main: true },
  unclassified: { limit: 50, factor: 0.7, main: false },
  residential: { limit: 50, factor: 0.6, main: false },
  living_street: { limit: 10, factor: 1, main: false },
  service: { limit: 20, factor: 0.75, main: false },
  // Fire trails and farm tracks: only where cars are explicitly welcome.
  track: { limit: 30, factor: 0.7, main: false },
};

const FOOT_ONLY = new Set(["corridor", "footway", "path", "pedestrian", "steps", "cycleway", "bridleway"]);
/** Highways are no place to walk unless a footpath, or permission, is mapped. */
const NO_FOOT_BY_DEFAULT = new Set(["motorway", "motorway_link", "trunk", "trunk_link"]);
const FOOTPATHS = new Set(["both", "left", "right", "yes"]);
const ROUGH = new Set(["unpaved", "gravel", "dirt", "ground", "sand", "earth", "compacted", "fine_gravel"]);
const PRIVATE_SERVICE = new Set(["driveway", "parking_aisle", "drive-through"]);
const ROUGH_MAX_KMH = 60;
const FERRY_KMH = 8;

const YES = new Set([
  "yes", "designated", "permissive", "destination", "customers", "public", "discouraged",
]);

/**
 * The most specific access tag wins, so `access=no` with `foot=yes` allows walking.
 * Any rule not known to be open to everyone, such as "permit" or "delivery", closes the road.
 */
function mayUse(tags: Tags, keys: string[], byDefault: boolean): boolean {
  for (const key of keys) {
    const value = tags[key];
    if (value === undefined || value === "unknown") continue;
    // "no|yes|yes" describes lanes, so one open lane is enough. "yes;private" is a mixed rule.
    return value.includes("|")
      ? value.split("|").some((lane) => YES.has(lane))
      : value.split(";").every((part) => YES.has(part.trim()));
  }
  return byDefault;
}

const CAR_KEYS = ["motorcar", "motor_vehicle", "vehicle", "access"];
const FOOT_KEYS = ["foot", "access"];

function limitFrom(tag: string | undefined, fallback: number): number {
  const kmh = Number.parseInt(tag ?? "", 10);
  return kmh >= 5 && kmh <= 130 ? kmh : fallback;
}

/** How a way may be used, or null when neither a car nor a walker can use it. */
export function roadUse(tags: Tags): RoadUse | null {
  if (tags.route === "ferry") {
    // Car ferries are part of the road network; passenger ferries are not a walk.
    const car = mayUse(tags, ["motorcar", "motor_vehicle", "vehicle"], false);
    return car
      ? { carForward: true, carBackward: true, foot: false, carKmh: FERRY_KMH, main: true }
      : null;
  }

  const highway = tags.highway ?? "";
  const carClass = CAR_CLASSES[highway];
  if (!carClass && !FOOT_ONLY.has(highway)) return null;
  if (PRIVATE_SERVICE.has(tags.service ?? "")) return null;

  const car = Boolean(carClass) && mayUse(tags, CAR_KEYS, highway !== "track");
  const footpath = [tags.sidewalk, tags["sidewalk:both"], tags["sidewalk:left"], tags["sidewalk:right"]]
    .some((value) => FOOTPATHS.has(value ?? ""));
  // A highway's general access tag is about vehicles, so it does not invite walkers.
  const foot = NO_FOOT_BY_DEFAULT.has(highway)
    ? mayUse(tags, ["foot"], footpath)
    : mayUse(tags, FOOT_KEYS, true);
  if (!car && !foot) return null;

  let carKmh = 0;
  if (car) {
    carKmh = limitFrom(tags.maxspeed, carClass.limit) * carClass.factor;
    if (ROUGH.has(tags.surface ?? "")) carKmh = Math.min(carKmh, ROUGH_MAX_KMH);
    carKmh = Math.max(5, Math.round(carKmh));
  }

  const oneway = tags["oneway:motor_vehicle"] ?? tags.oneway;
  const oneWayByDefault =
    highway === "motorway" ||
    tags.junction === "roundabout" ||
    tags.junction === "circular";
  const forwardOnly =
    oneway === "yes" || oneway === "1" || oneway === "true" ||
    (oneway === undefined && oneWayByDefault);
  const backwardOnly = oneway === "-1" || oneway === "reverse";
  // Lanes that swap direction by time of day cannot be relied on either way.
  const reversible = oneway === "reversible" || oneway === "alternating";

  return {
    carForward: car && !backwardOnly && !reversible,
    carBackward: car && !forwardOnly && !reversible,
    foot,
    carKmh,
    main: car && carClass.main,
  };
}

const CAR_BARRIERS = new Set([
  "bollard", "block", "jersey_barrier", "log", "cycle_barrier", "kissing_gate",
  "stile", "turnstile", "bus_trap", "sump_buster", "debris", "planter",
]);

/** Whether a point on a road stops cars going through it. */
export function blocksCars(tags: Tags): boolean {
  if (tags.barrier === undefined) return false;
  return !mayUse(tags, CAR_KEYS, !CAR_BARRIERS.has(tags.barrier) && tags.locked !== "yes");
}
