"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { LocateFixed } from "lucide-react";
import type { MemberLocation } from "@/lib/queries";
import type { Coordinates } from "@/lib/proximity";
import {
  hasMoved,
  type Ends,
  type MemberRoute,
  type NoMemberRoute,
  type TravelMode,
} from "@/lib/member-route";
import { setLocationSharing, recordMyLocation } from "./actions";
import { getRoute } from "./route-action";
import { LocationCard, type CardPanel } from "./location-card";
import { LocationMap } from "./location-map";
import { visiblePosition } from "./member-position";
import type { RouteState } from "./route-panel";

/** The map filling the screen, with one card over the bottom of it. */
export function LocationView({
  members,
  home,
  currentUserId,
}: {
  members: MemberLocation[];
  home: Coordinates | null;
  currentUserId: string | null;
}) {
  const me = members.find((m) => m.userId === currentUserId) ?? null;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<CardPanel>("glance");
  const [recentreCount, setRecentreCount] = useState(0);
  const cardRef = useRef<HTMLElement>(null);

  const other = members.find((m) => m.userId !== currentUserId) ?? null;
  const from = me && visiblePosition(me);
  const to = other && visiblePosition(other);
  const ends: Ends | null = from && to ? { from, to } : null;

  const router = useRouter();
  const [route, setRoute] = useState<(RouteState & { asked: Ends }) | null>(null);
  // Counts requests, so a late reply to an earlier one is ignored.
  const requestRef = useRef(0);
  const fittedRouteRef = useRef(false);

  // Off means off: a route goes as soon as either position does.
  if (route && !ends) setRoute(null);

  const result = route?.result;
  // The server can know a newer position than this page does. That is not a move:
  // one counts only once it differs from the route and from what the page showed.
  const moved = Boolean(
    route && result?.ok && ends && hasMoved(result, ends) && hasMoved(route.asked, ends),
  );
  // Once the page has caught up with the route, any later change is a real move.
  if (route && result?.ok && ends && hasMoved(route.asked, result) && !hasMoved(result, ends)) {
    setRoute({ ...route, asked: { from: result.from, to: result.to } });
  }
  const line = useMemo(
    () => (route && result?.ok ? { mode: route.mode, points: result.points } : null),
    // `mode` never changes without `result` being cleared first.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result],
  );

  /*
    Post one fresh fix for yourself while you are looking at the map.

    Scoped to this page on purpose: an app-wide hook would prompt for location
    permission when you open the shopping list. This is also the only path that
    works before OwnTracks is installed — and it stops the moment the page is
    backgrounded, which is precisely the limitation OwnTracks exists to cover.
  */
  useEffect(() => {
    if (!me?.sharing) return;
    if (!("geolocation" in navigator)) return;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        void recordMyLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyM: position.coords.accuracy ?? null,
        });
      },
      () => {
        // Denied, unavailable, or timed out. Not worth a banner: OwnTracks data
        // still renders, and the browser already told the user what it asked.
      },
      // Wifi and cell triangulation rather than GPS — far cheaper on battery,
      // and plenty for "roughly where is my partner". A minute-old cached fix
      // is accepted rather than forcing a new one.
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    );
  }, [me?.sharing]);

  function toggle() {
    if (!me) return;
    const next = !me.sharing;
    setError(null);
    startTransition(async () => {
      try {
        await setLocationSharing(next);
      } catch {
        setError("Could not change sharing. Try again.");
      }
    });
  }

  async function requestRoute(mode: TravelMode) {
    if (!ends) return;
    const request = ++requestRef.current;
    setRoute({ mode, result: null, asked: ends });
    let reply: MemberRoute | NoMemberRoute;
    try {
      reply = await getRoute(mode);
    } catch {
      reply = { ok: false, reason: "unavailable" };
    }
    if (request !== requestRef.current) return;
    setRoute({ mode, result: reply, asked: ends });
    // Move the dots to the newer positions the route was worked out for.
    if (reply.ok && hasMoved(reply, ends)) router.refresh();
    // Fit the line the first time only: after that the map stays where you put it.
    if (reply.ok && !fittedRouteRef.current) {
      fittedRouteRef.current = true;
      setRecentreCount((count) => count + 1);
    }
  }

  function showRoute() {
    fittedRouteRef.current = false;
    setPanel("glance");
    void requestRoute("driving");
  }

  function hideRoute() {
    requestRef.current++;
    setRoute(null);
  }

  // Close the card first, so the dots are fitted into the space that is left.
  function recentre() {
    setPanel("glance");
    setRecentreCount((count) => count + 1);
  }

  return (
    <div className="relative min-h-0 flex-1">
      <LocationMap
        members={members}
        home={home}
        route={line}
        recentreCount={recentreCount}
        keepDotsClear={panel === "glance"}
        cardRef={cardRef}
      />
      <button
        onClick={recentre}
        aria-label="Recentre map"
        className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-10 flex size-12 items-center justify-center rounded-full bg-background shadow-md"
      >
        <LocateFixed className="size-5" aria-hidden />
      </button>
      <LocationCard
        ref={cardRef}
        members={members}
        me={me}
        home={home}
        panel={panel}
        onPanelChange={setPanel}
        route={route}
        canRoute={ends !== null}
        routeMoved={moved}
        onShowRoute={showRoute}
        onHideRoute={hideRoute}
        onRouteMode={(mode) => {
          if (mode !== route?.mode) void requestRoute(mode);
        }}
        onRefreshRoute={() => void requestRoute(route?.mode ?? "driving")}
        sharingPending={pending}
        sharingError={error}
        onToggleSharing={toggle}
      />
    </div>
  );
}
