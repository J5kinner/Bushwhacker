"use client";

import { useRef } from "react";
import { Car, Footprints, RefreshCw } from "lucide-react";
import {
  describeDuration,
  describeGaps,
  describeNoRoute,
  type MemberRoute,
  type NoMemberRoute,
  type TravelMode,
} from "@/lib/member-route";
import { formatDistance } from "@/lib/proximity";
import { relativeAge } from "@/lib/relative-age";

/** The route on show: how you are travelling, and the answer once there is one. */
export type RouteState = {
  mode: TravelMode;
  result: MemberRoute | NoMemberRoute | null;
};

const MODES = [
  { mode: "driving", label: "Drive", Icon: Car },
  { mode: "walking", label: "Walk", Icon: Footprints },
] as const;

/** The way to the other person: drive or walk, how long, and how far. */
export function RoutePanel({
  name,
  capturedAt,
  route,
  moved,
  onModeChange,
  onRefresh,
}: {
  name: string;
  /** When the other person was last seen, which is where the route goes. */
  capturedAt: Date | null;
  route: RouteState;
  /** Whether either person has moved since the route was worked out. */
  moved: boolean;
  onModeChange: (mode: TravelMode) => void;
  onRefresh: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { mode, result } = route;

  const failed = result?.ok === false && result.reason === "unavailable";

  return (
    <div className="space-y-3">
      <div>
        <h2 ref={headingRef} tabIndex={-1} className="text-base font-medium outline-none">
          Route to {name}
        </h2>
        {capturedAt && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            To their last position, {relativeAge(capturedAt)}
          </p>
        )}
      </div>

      <div
        role="group"
        aria-label="How you are travelling"
        className="grid grid-cols-2 gap-1 rounded-lg bg-black/5 p-1 dark:bg-white/10"
      >
        {MODES.map(({ mode: option, label, Icon }) => (
          <button
            key={option}
            onClick={() => onModeChange(option)}
            aria-pressed={mode === option}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-md text-base ${
              mode === option ? "bg-background font-medium shadow-sm" : "text-zinc-600 dark:text-zinc-300"
            }`}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>

      <div role="status" className="min-h-12">
        {result === null && (
          <p className="text-base text-zinc-500 dark:text-zinc-400">Working out the route…</p>
        )}
        {result?.ok === false && (
          <p className="text-base">{describeNoRoute(result.reason, mode)}</p>
        )}
        {result?.ok && (
          <>
            <p className="text-lg font-medium">
              {describeDuration(result.seconds)}
              <span className="font-normal text-zinc-500 dark:text-zinc-400">
                {" "}
                · {formatDistance(result.metres)}
              </span>
            </p>
            {mode === "driving" && (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Without live traffic</p>
            )}
            {describeGaps(result.gaps, name).map((note) => (
              <p key={note} className="text-sm text-amber-700 dark:text-amber-400">
                {note}
              </p>
            ))}
            {moved && <p className="text-sm">One of you has moved since.</p>}
          </>
        )}
      </div>

      {(failed || moved) && (
        <button
          onClick={() => {
            // This button goes while the route is worked out, so focus needs somewhere to land.
            headingRef.current?.focus();
            onRefresh();
          }}
          className="flex min-h-11 w-full items-center justify-center gap-2 text-base underline"
        >
          <RefreshCw className="size-4" aria-hidden />
          {failed ? "Try again" : "Update route"}
        </button>
      )}
    </div>
  );
}
