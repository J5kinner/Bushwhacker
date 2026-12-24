# 0018. Calculate routes ourselves instead of using a routing service

- **Status:** Accepted; the trial passed on Vercel
- **Date:** 2026-12-24

## Context

The Location tab is to draw a driving or walking route between the two of us, for free.
Hosted routing services can fail, limit us or change address, and would be told both positions.
We will mostly use this in Sydney, but want it to work anywhere in NSW.
A box around Sydney, the Blue Mountains and the Central Coast alone holds about 489,000 mapped roads and paths, about 151,000 of them ordinary driving roads (counted in OpenStreetMap on 2026-12-24).
All of NSW holds about 887,000 ways a car or walker may use.

## Decision

Prepare compact road data for NSW from OpenStreetMap, split into small squares, and calculate routes from it on HomeSync's own server.
The data is one file in a private Vercel Blob store, copied into the app when it is built, so nothing is fetched when a route is requested.
A build that cannot get the file still succeeds, without routes.
Each route reads only the squares its search reaches, so no margin has to be guessed.
Long trips use every road near each end and only main roads in between.
A trial must first show that its size, speed and routes are acceptable.
If NSW is still too big or slow, try Sydney, the Blue Mountains and the Central Coast alone.
If that fails too, there is no route line and the Directions button does the job.

Rejected:

- **Keeping the file in the repository:** each rebuild would add about 53 MB to its history for good.
- **Loading only the roads visible on the map:** the best route can leave the screen, and zooming would change the answer.
- **Fetching roads live from OpenStreetMap's public query servers:** another outside service, and one was overloaded twice while we were planning this.
- **openrouteservice or another hosted service:** the reliance we want to avoid.
- **Calculating on the phone:** each phone would have to download and keep road data, which an iPhone may clear.
  It would not make the feature work offline, because the other person's position comes from our server anyway.

## Consequences

- No outside routing service is needed when a route is requested, and no one new receives our positions.
- We own a road-file builder and a route finder, and must rebuild the squares to pick up road changes.
- Driving times come from speed limits and road types, with no traffic.
- There are no routes outside NSW and the ACT, which the NSW extract includes.
- Turn bans that run through a road rather than one junction, and bans that depend on the time of day, are ignored.
- Map pictures still come from OpenStreetMap's server, which does not allow downloading areas for offline use.

## Trial results

Measured on 2026-12-24 on a Vercel preview (Hobby plan, Sydney) and on a Mac (Node 26), using Geofabrik's NSW extract of 2026-12-23.

| Measure | Vercel | Mac |
| --- | --- | --- |
| First route in a new process | 0.5 seconds | 0.02 to 0.4 seconds |
| Ten test drives, once started | 0.01 to 0.7 seconds | under 0.2 seconds |
| Longest drive tried, Sydney to Broken Hill | 1.1 seconds, then 0.7 | 0.2 seconds |
| Memory after one route | about 250 MB | about 130 to 500 MB |
| Memory after every test route in one process | about 800 MB | about 850 MB |

The road data for NSW and the ACT is 53 MB, built in 20 seconds from a 274 MB extract.
The Vercel figures come from one visit to a temporary page, so there is only one true first route, and they leave out the time Vercel takes to start the function.
Memory grows as more roads are read and is never released, but stayed well under the 2 GB limit.

Ten drives were compared with OSRM, an independent router using the same map.
Eight followed 84% or more of the same roads, with times within 3 minutes on seven of them and 5 minutes on the other.
The other two, Hornsby to Cronulla and Sydney to Dubbo, took different roads at similar times.
OSRM confirmed the three drives that differed most by following them at the same distance.

Seven of the ten trips were short enough to walk (under 40 km in a straight line).
OSRM's routes were up to 5% longer than ours.
Walking routes differ more in which footpaths they use, and one check led to keeping walkers off highways with no footpath mapped.

After review, the road data was rebuilt to close permit-only and similar roads, and to stop drives starting or ending on roads that bollards or turn bans cut off.
All the test drives were unchanged.
Indoor station passages were added for walkers, because parts of Central Station had no way out without them.
About 1,300 random drives between the CBD and places within 2 km of a road all found a route.
Someone in a larger cut-off group of roads, such as on an island, can still get no route.
The Vercel timings above were taken with the file before these rebuilds, which is the same size and gave the same local timings.

A route ends at the nearest usable road, up to 2 km from the person, so each route also reports that gap.

Driving speeds were adjusted once after the first run, using the same trips, so the close times are partly by design.
None of the times include traffic, and they have not been compared with Google Maps or Apple Maps.
