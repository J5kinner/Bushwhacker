/**
 * Links that open directions in the phone's own maps apps.
 *
 * Plain URLs: no key, no quota and nothing to fail on our side. The starting
 * point is left out so the maps app uses the phone's live position, which is
 * fresher than anything we have stored.
 */
import type { Coordinates } from "./proximity.ts";
import type { TravelMode } from "./routing.ts";

/** Six decimals is about 10 cm, and never prints in exponent form. */
const toPair = ({ latitude, longitude }: Coordinates) =>
  `${latitude.toFixed(6)},${longitude.toFixed(6)}`;

/** Without a mode, the maps app chooses how to travel. */
export function googleMapsUrl(destination: Coordinates, mode?: TravelMode): string {
  const travel = mode ? `&travelmode=${mode}` : "";
  return `https://www.google.com/maps/dir/?api=1&destination=${toPair(destination)}${travel}`;
}

/** Apple's unified Maps link, which needs iOS 18.4 or later. */
export function appleMapsUrl(destination: Coordinates, mode?: TravelMode): string {
  const travel = mode ? `&mode=${mode}` : "";
  return `https://maps.apple.com/directions?destination=${toPair(destination)}${travel}`;
}
