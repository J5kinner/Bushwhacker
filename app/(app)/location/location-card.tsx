"use client";

import { useEffect, useRef, type Ref } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  ExternalLink,
  MapPin,
  Navigation,
  Route as RouteIcon,
} from "lucide-react";
import type { MemberLocation } from "@/lib/queries";
import { homeStatus, describeHomeStatus } from "@/lib/home";
import type { Coordinates } from "@/lib/proximity";
import { appleMapsUrl, googleMapsUrl } from "@/lib/directions";
import { relativeAge } from "@/lib/relative-age";
import type { TravelMode } from "@/lib/member-route";
import { memberColour, visiblePosition } from "./member-position";
import { ProximityMeter } from "./proximity-meter";
import { RoutePanel, type RouteState } from "./route-panel";

export type CardPanel = "glance" | "details" | "directions";

/**
 * A battery at a glance: shell, terminal cap, and a fill proportional to the
 * charge.
 *
 * Drawn rather than borrowed from Lucide, whose Battery* icons only step in
 * thirds — they cannot honestly picture 64%. Amber below a fifth, matching the
 * old low-battery pill: the fill alone is easy to miss on a phone in daylight.
 */
function BatteryGauge({ pct }: { pct: number }) {
  // The shell's interior runs x=1.5 to 15.5. A floor keeps a nearly-flat
  // battery visible as a sliver rather than nothing at all.
  const fill = Math.max(0.5, (Math.min(100, Math.max(0, pct)) / 100) * 14);

  return (
    <span
      className={`inline-flex items-center gap-1 ${
        pct <= 20 ? "text-amber-600 dark:text-amber-400" : ""
      }`}
    >
      <svg viewBox="0 0 20 12" className="h-3 w-5 shrink-0" aria-hidden>
        <rect
          x="0.5"
          y="0.5"
          width="16"
          height="11"
          rx="2.5"
          fill="none"
          stroke="currentColor"
        />
        <path
          d="M18 4.5v3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect x="1.5" y="1.5" width={fill} height="9" rx="1.5" fill="currentColor" />
      </svg>
      <span className="sr-only">Battery </span>
      {pct}%
    </span>
  );
}

/** One member: the colour of their dot, name, freshness, and where they are. */
function MemberSummary({
  member,
  colour,
  home,
  showAccuracy,
}: {
  member: MemberLocation;
  colour: string;
  home: Coordinates | null;
  showAccuracy: boolean;
}) {
  const position = visiblePosition(member);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 wrap-break-word text-base font-medium">
          <span
            aria-hidden
            className="mr-2 inline-block size-3 rounded-full"
            style={{ background: colour }}
          />
          {member.name}
        </p>
        {position && member.capturedAt && (
          <p className="shrink-0 text-sm text-zinc-500 dark:text-zinc-400">
            {relativeAge(member.capturedAt)}
          </p>
        )}
      </div>

      {position ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" aria-hidden />
            {home === null ? (
              <Link
                href="/settings"
                className="inline-flex min-h-11 items-center underline"
              >
                Set home in Settings
              </Link>
            ) : (
              describeHomeStatus(homeStatus(position, member.accuracyM, home))
            )}
          </span>
          {showAccuracy && member.accuracyM !== null && (
            <span className="inline-flex items-center gap-1">
              <Crosshair className="size-3.5" aria-hidden />±{member.accuracyM} m
            </span>
          )}
          {member.batteryPct !== null && <BatteryGauge pct={member.batteryPct} />}
        </div>
      ) : (
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {member.sharing ? "Sharing on, no position yet" : "Not sharing location"}
        </p>
      )}
    </div>
  );
}

function SharingSwitch({
  sharing,
  pending,
  onToggle,
}: {
  sharing: boolean;
  pending: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-base">Share my location</p>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {sharing ? "On" : "Off — nothing is stored"}
        </p>
      </div>
      <button
        onClick={onToggle}
        disabled={pending}
        role="switch"
        aria-checked={sharing}
        aria-label="Share my location"
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors after:absolute after:-inset-2 disabled:opacity-50 ${
          sharing ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-700"
        }`}
      >
        <span
          className={`absolute top-1 size-5 rounded-full bg-white transition-all ${
            sharing ? "left-6" : "left-1"
          }`}
        />
      </button>
    </div>
  );
}

const MAPS_LINK_CLASS =
  "flex min-h-12 items-center justify-center gap-2 rounded-lg border border-black/10 text-base font-medium dark:border-white/15";

/** Choose a maps app. Both are offered because we cannot tell which are installed. */
function DirectionsPanel({
  member,
  destination,
  mode,
  onClose,
}: {
  member: MemberLocation;
  destination: Coordinates;
  /** How the route on show travels, or undefined to let the maps app choose. */
  mode: TravelMode | undefined;
  onClose: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The button that opened this panel has gone, so focus needs somewhere to land.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-medium outline-none"
      >
        Directions to {member.name}
      </h2>
      {member.capturedAt && (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          To their last position, {relativeAge(member.capturedAt)}
        </p>
      )}
      <div className="mt-3 grid gap-2">
        <a
          href={appleMapsUrl(destination, mode)}
          target="_blank"
          rel="noreferrer"
          className={MAPS_LINK_CLASS}
        >
          Apple Maps <ExternalLink className="size-4" aria-hidden />
        </a>
        <a
          href={googleMapsUrl(destination, mode)}
          target="_blank"
          rel="noreferrer"
          className={MAPS_LINK_CLASS}
        >
          Google Maps <ExternalLink className="size-4" aria-hidden />
        </a>
        <button onClick={onClose} className="min-h-11 text-base">
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The card over the bottom of the map: the other person at a glance, and
 * everything else one tap away behind the handle.
 */
export function LocationCard({
  ref,
  members,
  me,
  home,
  panel,
  onPanelChange,
  route,
  canRoute,
  routeMoved,
  onShowRoute,
  onHideRoute,
  onRouteMode,
  onRefreshRoute,
  sharingPending,
  sharingError,
  onToggleSharing,
}: {
  ref: Ref<HTMLElement>;
  members: MemberLocation[];
  me: MemberLocation | null;
  home: Coordinates | null;
  panel: CardPanel;
  onPanelChange: (panel: CardPanel) => void;
  /** The route on show, or null when there is none. */
  route: RouteState | null;
  canRoute: boolean;
  routeMoved: boolean;
  onShowRoute: () => void;
  onHideRoute: () => void;
  onRouteMode: (mode: TravelMode) => void;
  onRefreshRoute: () => void;
  sharingPending: boolean;
  sharingError: string | null;
  onToggleSharing: () => void;
}) {
  const handleRef = useRef<HTMLButtonElement>(null);
  const other = members.find((m) => m.userId !== me?.userId) ?? null;
  const destination = other && visiblePosition(other);

  // They may stop sharing while the chooser is open.
  const shown = panel === "directions" && !destination ? "glance" : panel;
  const open = shown !== "glance";

  function closeDirections() {
    onPanelChange("glance");
    handleRef.current?.focus();
  }

  return (
    <section
      ref={ref}
      aria-label="Who is where"
      className="absolute inset-x-0 bottom-0 z-10 flex max-h-[80%] flex-col rounded-t-2xl bg-background shadow-[0_-2px_12px_rgba(0,0,0,0.15)]"
    >
      <button
        ref={handleRef}
        onClick={() => onPanelChange(open ? "glance" : "details")}
        aria-expanded={open}
        aria-label={shown === "directions" ? "Close directions" : "Details"}
        className="flex min-h-11 w-full shrink-0 items-center justify-center text-zinc-500 dark:text-zinc-400"
      >
        {open ? (
          <ChevronDown className="size-6" aria-hidden />
        ) : (
          <ChevronUp className="size-6" aria-hidden />
        )}
      </button>

      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4">
        {shown === "directions" && other && destination ? (
          <DirectionsPanel
            member={other}
            destination={destination}
            mode={route?.mode}
            onClose={closeDirections}
          />
        ) : (
          <>
            {other && route && shown === "glance" ? (
              <RoutePanel
                name={other.name}
                capturedAt={other.capturedAt}
                route={route}
                moved={routeMoved}
                onModeChange={onRouteMode}
                onRefresh={onRefreshRoute}
              />
            ) : other ? (
              <MemberSummary
                member={other}
                colour={memberColour(members, other.userId)}
                home={home}
                showAccuracy={shown === "details"}
              />
            ) : (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                No one else in the household yet.
              </p>
            )}

            {destination && (
              <div className="flex gap-2">
                {canRoute && (
                  <button
                    onClick={route ? onHideRoute : onShowRoute}
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg border border-black/10 text-base font-medium dark:border-white/15"
                  >
                    <RouteIcon className="size-4" aria-hidden />
                    {route ? "Hide route" : "Show route"}
                  </button>
                )}
                <button
                  onClick={() => onPanelChange("directions")}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-primary text-base font-medium text-primary-foreground"
                >
                  <Navigation className="size-4" aria-hidden />
                  Directions
                </button>
              </div>
            )}

            {shown === "glance" && me && !me.sharing && (
              <button
                onClick={() => onPanelChange("details")}
                className="min-h-11 w-full text-left text-sm text-amber-700 underline dark:text-amber-400"
              >
                Your location sharing is off
              </button>
            )}

            {shown === "details" && (
              <>
                {me && (
                  <div className="space-y-4 border-t border-black/10 pt-4 dark:border-white/15">
                    <MemberSummary
                      member={me}
                      colour={memberColour(members, me.userId)}
                      home={home}
                      showAccuracy
                    />
                    <SharingSwitch
                      sharing={me.sharing}
                      pending={sharingPending}
                      onToggle={onToggleSharing}
                    />
                    {sharingError && (
                      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                        {sharingError}
                      </p>
                    )}
                  </div>
                )}
                <ProximityMeter members={members} />
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
