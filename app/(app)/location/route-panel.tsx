"use client";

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
  route,
  moved,
  onModeChange,
  onRefresh,
}: {
  name: string;
  route: RouteState;
  /** Whether either person has moved since the route was worked out. */
  moved: boolean;
  onModeChange: (mode: TravelMode) => void;
  onRefresh: () => void;
}) {
  const { mode, result } = route;

  const failed = result?.ok === false && result.reason === "unavailable";

  return (
    <div className="space-y-3">
      <h2 className="text-base font-medium">Route to {name}</h2>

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
          </>
        )}
      </div>

      {(failed || moved) && (
        <button
          onClick={onRefresh}
          className="flex min-h-11 w-full items-center justify-center gap-2 text-base underline"
        >
          <RefreshCw className="size-4" aria-hidden />
          {failed ? "Try again" : "Update route"}
        </button>
      )}
    </div>
  );
}
