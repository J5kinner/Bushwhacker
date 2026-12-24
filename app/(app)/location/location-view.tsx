"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { LocateFixed } from "lucide-react";
import type { MemberLocation } from "@/lib/queries";
import type { Coordinates } from "@/lib/proximity";
import { setLocationSharing, recordMyLocation } from "./actions";
import { LocationCard, type CardPanel } from "./location-card";
import { LocationMap } from "./location-map";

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
        recentreCount={recentreCount}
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
        sharingPending={pending}
        sharingError={error}
        onToggleSharing={toggle}
      />
    </div>
  );
}
