# 0018. Calculate routes ourselves instead of using a routing service

- **Status:** Proposed, pending the trial
- **Date:** 2026-12-24

## Context

The Location tab is to draw a driving or walking route between the two of us, for free.
Hosted routing services can fail, limit us or change address, and would be told both positions.
We will mostly use this in Sydney, but want it to work anywhere in NSW.
A box around Sydney, the Blue Mountains and the Central Coast alone holds about 489,000 mapped roads and paths, about 151,000 of them ordinary driving roads (counted in OpenStreetMap on 2026-12-24).
NSW will hold more; the trial measures how much.

## Decision

Prepare compact road data for NSW from OpenStreetMap, split into small squares, and calculate routes from it on HomeSync's own server.
Each route loads only the squares around and between the two of us, plus a margin.
Long trips use every road near each end and only main roads in between.
A trial must first show that its size, speed and routes are acceptable.
If NSW is still too big or slow, try Sydney, the Blue Mountains and the Central Coast alone.
If that fails too, there is no route line and the Directions button does the job.

Rejected:

- **Loading only the roads visible on the map:** the best route can leave the screen, and zooming would change the answer.
- **Fetching roads live from OpenStreetMap's public query servers:** another outside service, and one was overloaded twice while we were planning this.
- **openrouteservice or another hosted service:** the reliance we want to avoid.
- **Calculating on the phone:** each phone would have to download and keep road data, which an iPhone may clear.
  It would not make the feature work offline, because the other person's position comes from our server anyway.

## Consequences

- No outside routing service is needed when a route is requested, and no one new receives our positions.
- We own a road-file builder and a route finder, and must rebuild the squares to pick up road changes.
- Driving times come from speed limits and road types, with no traffic.
- There are no routes outside NSW, or for trips that need roads across the border, including through the ACT.
- Map pictures still come from OpenStreetMap's server, which does not allow downloading areas for offline use.
