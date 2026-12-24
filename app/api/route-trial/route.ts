// TEMPORARY: times fixed trips between public landmarks on a Vercel preview.
// Removed once the results are recorded in ADR 0018.
import { openRoads } from "@/lib/road-data";
import { findRoute } from "@/lib/routing";

const TRIPS: [string, number[], number[]][] = [
  ["Town Hall > Sydney Airport", [-33.8732, 151.2069], [-33.9356, 151.166]],
  ["Parramatta > Bondi Beach", [-33.817, 151.005], [-33.8908, 151.2743]],
  ["Manly Wharf > Chatswood", [-33.8, 151.284], [-33.7972, 151.1805]],
  ["Hornsby > Cronulla", [-33.703, 151.098], [-34.056, 151.152]],
  ["Penrith > Circular Quay", [-33.75, 150.696], [-33.8615, 151.211]],
  ["Newtown > Surry Hills", [-33.8978, 151.1795], [-33.884, 151.2115]],
  ["Palm Beach > Campbelltown", [-33.5965, 151.3235], [-34.064, 150.814]],
  ["Katoomba > Blackheath", [-33.712, 150.3119], [-33.6355, 150.285]],
  ["Gosford > Terrigal", [-33.4235, 151.3415], [-33.448, 151.4445]],
  ["Sydney > Dubbo", [-33.8732, 151.2069], [-32.2465, 148.604]],
  ["EXTRA Sydney > Broken Hill", [-33.8732, 151.2069], [-31.959, 141.466]],
  ["EXTRA Albury > Tweed Heads", [-36.0806, 146.916], [-28.177, 153.541]],
  ["EXTRA Goulburn > Cooma", [-34.754, 149.718], [-36.235, 149.125]],
];
let requests = 0;

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const trip = TRIPS[Number(query.get("trip"))];
  const mode = query.get("mode") === "walking" ? "walking" : "driving";
  if (!trip) return Response.json({ error: "no such trip" }, { status: 400 });
  const started = performance.now();
  const roads = openRoads();
  if (!roads) return Response.json({ error: "no road data" }, { status: 503 });
  const at = ([latitude, longitude]: number[]) => ({ latitude, longitude });
  const route = findRoute(roads, at(trip[1]), at(trip[2]), mode);
  return Response.json({
    trip: trip[0], mode, first: requests++ === 0,
    ms: Math.round(performance.now() - started),
    km: route.ok ? Math.round(route.metres / 100) / 10 : route.reason,
    minutes: route.ok ? Math.round(route.seconds / 60) : null,
    memoryMB: Math.round(process.memoryUsage().rss / 1e6),
  });
}
