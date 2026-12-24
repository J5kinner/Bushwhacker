"use server";

// Apart from the other actions, which Settings also imports: whatever imports
// this file has the 53 MB of road data deployed with it.
import { getCurrentUserId } from "@/lib/household";
import type { MemberRoute, NoMemberRoute, TravelMode } from "@/lib/member-route";
import { getMemberLocations } from "@/lib/queries";
import { openRoads } from "@/lib/road-data";
import { findRoute } from "@/lib/routing";
import { visiblePosition } from "./member-position";

/**
 * The way from the signed-in member to the other one, by car or on foot.
 *
 * Takes only the mode: both positions come from the database, under the same
 * sharing rule as the dots, so a caller cannot ask about anywhere else. Nothing
 * is stored or logged.
 */
export async function getRoute(mode: TravelMode): Promise<MemberRoute | NoMemberRoute> {
  const userId = await getCurrentUserId();
  if (!userId) return { ok: false, reason: "no-position" };
  if (mode !== "driving" && mode !== "walking") return { ok: false, reason: "unavailable" };

  const members = await getMemberLocations();
  const me = members.find((m) => m.userId === userId);
  const other = members.find((m) => m.userId !== userId);
  const from = me && visiblePosition(me);
  const to = other && visiblePosition(other);
  if (!from || !to) return { ok: false, reason: "no-position" };

  const roads = openRoads();
  if (!roads) return { ok: false, reason: "unavailable" };
  const route = findRoute(roads, from, to, mode);
  return route.ok ? { ...route, from, to } : route;
}
