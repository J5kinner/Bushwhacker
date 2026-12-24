import { openSync, readSync } from "node:fs";
import { join } from "node:path";
import { RoadPack } from "./road-pack.ts";

let roads: RoadPack | null = null;

/**
 * The road data bundled with the app, or null when this build has none.
 * Kept open between requests, so roads already read are not read again.
 */
export function openRoads(): RoadPack | null {
  if (roads) return roads;
  try {
    const file = openSync(join(process.cwd(), "data", "roads.bin"), "r");
    roads = new RoadPack((offset, length) => {
      const bytes = Buffer.allocUnsafeSlow(length);
      readSync(file, bytes, 0, length, offset);
      return bytes;
    });
    return roads;
  } catch {
    return null;
  }
}
