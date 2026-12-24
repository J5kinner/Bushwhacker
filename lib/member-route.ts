/**
 * What the Location card says about a route between the two of us.
 *
 * Only types come from the route finder, so none of it reaches the phone.
 */
import { distanceBetween, formatDistance, type Coordinates } from "./proximity.ts";
import type { NoRoute, Route, TravelMode } from "./routing.ts";

export type { TravelMode };

/** Where you are, and where they are. */
export type Ends = { from: Coordinates; to: Coordinates };
/** A route from you to them, with the two positions it was worked out for. */
export type MemberRoute = Route & Ends;
export type NoMemberRoute = {
  ok: false;
  reason: NoRoute["reason"] | "no-position" | "unavailable";
};

/** Phones drift by tens of metres while sitting still, so less than this is not a move. */
const MOVED_M = 100;
/** People are rarely exactly on a road, so a shorter gap is not worth mentioning. */
const GAP_M = 200;

export function describeDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `About ${minutes} min`;
  const rest = minutes % 60;
  return `About ${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

/** Where the route stops short of either person, such as across water. */
export function describeGaps(gaps: Route["gaps"], name: string): string[] {
  const notes: string[] = [];
  if (gaps.from > GAP_M) notes.push(`The route starts ${formatDistance(gaps.from)} from you.`);
  if (gaps.to > GAP_M) notes.push(`The route stops ${formatDistance(gaps.to)} short of ${name}.`);
  return notes;
}

export function describeNoRoute(reason: NoMemberRoute["reason"], mode: TravelMode): string {
  switch (reason) {
    case "no-position":
      return "We need a position for both of you to work out a route.";
    case "outside-area":
      return "One of you is too far from a road we know. Routes cover NSW and the ACT.";
    case "too-far":
      return "That is too far to walk.";
    case "no-route":
      return mode === "driving" ? "We could not find a way to drive there." : "We could not find a way to walk there.";
    case "unavailable":
      return "We could not work out the route just now.";
  }
}

/** Whether either person has moved between two moments. */
export function hasMoved(before: Ends, now: Ends): boolean {
  return (
    distanceBetween(before.from, now.from) > MOVED_M || distanceBetween(before.to, now.to) > MOVED_M
  );
}
