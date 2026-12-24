# Location full-screen map — plan

- **Date:** 2026-12-24
- **Status:** PR 1 approved; PRs 2 and 3 to follow

See [intent.md](intent.md) and [spec.md](spec.md).

## Order of work

| PR | What it adds | Needs | Review load |
| --- | --- | --- | --- |
| 1 | Full-screen map with the two dots, bottom card, Directions | — | Medium: a UI rewrite within one folder |
| 2 | Trial: build the road data and measure it; nothing visible in the app | — | Medium: new route-finding code, all in one place |
| 3 | Route line with the Drive/Walk toggle | 1 merged, 2 passed | Medium |

PR 1 is the priority and is complete without the others.
None of them changes the database.

## PR 1 — `feat/location-full-screen-map`

- [x] `lib/directions.ts` and tests: build the Apple and Google links.
- [x] `lib/relative-age.ts` and tests: move `relativeAge` out of `location-view.tsx`, taking "now" as an argument, so it can be tested.
- [x] `location/location-map.tsx`: fill its container, keep today's dots and names, fix each colour to its person, fit only when the people shown change, add recentre, and pad for the card.
- [x] `location/member-position.ts` (new): one colour per person, and the single rule for when a position may be shown.
- [x] `location/location-card.tsx` (new): the Glance, Details and Directions states, with the member rows and battery gauge moved from `location-view.tsx`.
- [x] `location/location-view.tsx`: keep the self-fix and sharing logic, and lay out the map and card.
- [x] `location/page.tsx` and `location-frame.tsx` (new): fixed full-height area above the nav, a screen-reader-only heading, and the setup notice above the map.
  Isolate its stacking so Leaflet's layers stay below the nav.
- [x] `location/loading.tsx`: match the new full-height shape.

## PR 2 — `feat/route-trial`

- [x] `scripts/build-road-graph.mjs` and `osm-pbf.mjs`: turn an OpenStreetMap extract of NSW into compact road squares, with main roads kept apart for long trips, with one-way streets, turn restrictions, speeds and walking access.
  Jonah approves the extract's source and size before it is downloaded.
- [x] `lib/road-rules.ts`, `lib/road-pack.ts`, `lib/routing.ts` and tests: find the nearest road to each person and the quickest route, for driving and walking.
  Read only the squares the search reaches.
  Test on a small made-up road network, including routes that cross squares, one-way streets, banned turns, no route and outside NSW.
- [x] Measure size, memory, first-route time and later-route time locally.
- [x] Repeat the timings on a Vercel preview.
- [x] Compare ten real trips, driving and walking, with an independent router (OSRM): seven around Sydney, one each in the Blue Mountains and on the Central Coast, and one long regional drive.
- [x] Decide where the road data is kept (a private Vercel Blob store, copied in at build time), and record the results in [ADR 0018](../../decisions/0018-calculate-routes-ourselves.md).

**Pass mark:** the first route takes under 5 seconds and later ones under 1 second, it stays within the free Vercel plan, and all ten routes are sensible and legal to drive or walk.
If NSW misses, repeat the trial with Sydney, the Blue Mountains and the Central Coast alone.
If that misses too, stop here and keep Directions.

## PR 3 — `feat/location-route`

- [x] `location/actions.ts`: add `getRoute(mode)`, for signed-in household members only.
- [x] `location/route-panel.tsx` (new): the toggle, time, distance, loading, failure and "Update route".
- [x] Say so when the route stops well short of a person, such as across water, using the route's `gaps`.
- [x] `location/location-map.tsx`: draw the line beneath the dots, remove it, and fit it when it first appears.
- [x] `location/location-view.tsx` and `location-card.tsx`: hold the route state.
- [x] `lib/directions.ts`: add the travel mode to both links.
- [x] `README.md`: how to rebuild the road data (done in PR 2).
- [x] `next.config.ts`: bundle `data/roads.bin` with the Location route through `outputFileTracingIncludes`, or it will be missing on Vercel.

## Risks

- **An old position.** Directions and routes go to the last known position, so its age stays on the card and in the directions chooser.
- **The card covering a dot.** Fitting uses the card's measured height, checked on a small phone.
- **Maps links from the installed app.** These can behave differently from a browser tab, so check both on the real phones.
- **An iPhone older than iOS 18.4.** The Apple link may not work; Google Maps is still offered.
- **The road data being too big or slow.** The trial finds out before any route screen is built.
- **Roads changing.** Routes go stale until the road data is rebuilt.
- **OpenStreetMap's picture server failing.** The dots still show, on a plain background.
- **Sharing turned off mid-route.** The next refresh removes the dot, line and Directions.

## Verify

- Every PR: `pnpm run build`, `pnpm run lint` and `pnpm test`, with output in the PR.
- PR 1, on both phones from the home screen:
  - both dots are visible on opening, clear of the card, and still show with map pictures blocked;
  - the map fills the screen, and the nav and card stay usable;
  - panning survives the one-minute refresh, and recentre works;
  - both Directions links open at the right place;
  - with either person's sharing off, or no position yet, the card says so.
- PR 2: the pass mark above, with the measurements in the PR.
- PR 3, on both phones:
  - Drive and Walk change the line, time and distance, and carry into Directions;
  - with routing made to fail, both dots and Directions still work and the card explains why.

## Rollback

Revert the PR.
There is no data to undo.
