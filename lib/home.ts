/**
 * Where a member is relative to the household's home, in words a person would
 * use. Builds on the haversine in `proximity.ts`.
 *
 * Pure and dependency-free (nothing from `@/db`), so it runs in the client view
 * and is unit-testable without a database.
 */
import { distanceBetween, type Coordinates } from "./proximity.ts";

/** Within this many metres of home counts as "at home" before accuracy widens it. */
export const HOME_RADIUS_M = 150;

/**
 * A fix reporting worse accuracy than this is too vague to say "at home".
 * A wifi-derived fix of a kilometre or two would otherwise widen the radius
 * until almost anywhere in the suburb claimed to be home.
 */
export const HOME_MAX_ACCURACY_M = 300;

/** True when a stored home pair is a real, usable coordinate. */
export function isHomeSet(
  latitude: number | null,
  longitude: number | null,
): boolean {
  return (
    latitude !== null &&
    longitude !== null &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude)
  );
}

/** Whether a latitude/longitude pair is within the valid ranges. */
export function isValidCoordinates(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export interface HomeStatus {
  distanceM: number;
  atHome: boolean;
}

/**
 * Distance from home, and whether that counts as being at home.
 *
 * At home means within HOME_RADIUS_M plus the fix's own reported accuracy, so a
 * fuzzy-but-honest fix beside the house still reads "At home". A fix vaguer
 * than HOME_MAX_ACCURACY_M never claims it: we cannot tell, so we show the
 * distance instead. A missing accuracy is treated as exact, as the proximity
 * meter does.
 */
export function homeStatus(
  position: Coordinates,
  accuracyM: number | null,
  home: Coordinates,
): HomeStatus {
  const distanceM = distanceBetween(position, home);
  const accuracy = accuracyM ?? 0;
  const atHome =
    accuracy <= HOME_MAX_ACCURACY_M && distanceM <= HOME_RADIUS_M + accuracy;
  return { distanceM, atHome };
}

/** "At home", or "350 m from home" / "2.4 km from home". */
export function describeHomeStatus(status: HomeStatus): string {
  if (status.atHome) return "At home";
  const metres = Math.round(status.distanceM);
  if (metres < 1_000) return `${metres} m from home`;
  return `${(status.distanceM / 1_000).toFixed(1)} km from home`;
}
