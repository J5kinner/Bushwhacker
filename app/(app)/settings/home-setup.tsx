"use client";

import { useState, useTransition } from "react";
import { Home, LocateFixed } from "lucide-react";
import { setHome } from "./actions";

/**
 * Pin the household's home from this phone's current position.
 *
 * Geolocation is asked for only on tap, never on page load, so opening
 * Settings does not prompt for permission. High accuracy because the point is
 * kept: a coarse wifi fix would pin home a few streets away.
 */
export function HomeSetup({ isSet }: { isSet: boolean }) {
  const [pending, startTransition] = useTransition();
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save(input: { latitude: number; longitude: number } | null) {
    setError(null);
    startTransition(async () => {
      try {
        const saved = await setHome(input);
        if (!saved) setError("Could not save home. Try again.");
      } catch {
        setError("Could not save home. Try again.");
      }
    });
  }

  function useCurrentLocation() {
    if (!("geolocation" in navigator)) {
      setError("This browser cannot share its location.");
      return;
    }
    setError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        save({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      () => {
        setLocating(false);
        setError("Could not get your location. Check the permission and try again.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  }

  const busy = pending || locating;

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm">
        <Home className="size-4 shrink-0 text-zinc-500" aria-hidden />
        {isSet ? "Home is set" : "Home is not set"}
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Stand at home, then tap below. Location then says &ldquo;At home&rdquo;
        or how far away each of you is.
      </p>

      {error && (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={useCurrentLocation}
          disabled={busy}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-black/10 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/15"
        >
          <LocateFixed className="size-4" aria-hidden />
          {locating ? "Finding you…" : "Use my current location as home"}
        </button>
        {isSet && (
          <button
            onClick={() => save(null)}
            disabled={busy}
            className="min-h-11 rounded-lg border border-black/10 px-3 py-2 text-sm disabled:opacity-50 dark:border-white/15"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
