# Location full-screen map — intent

- **Date:** 2026-12-24
- **Status:** approved

## Problem

The map on the Location tab is a small box in the middle of a page of settings and numbers.
It shows roughly where the other person is, but not how long it would take to reach them, or how to get there.
To go and meet them, we have to leave the app and find the same spot again in a maps app.

## Desired outcome

In order of importance:

1. The map fills the screen and we can both be seen on it, as two dots, as soon as it opens.
2. If it can be worked out, the way between us is drawn on the map, with roughly how long it takes to drive or walk.

One card at the bottom says how the other person is placed, and one tap opens directions to them in Apple Maps or Google Maps.
Nothing about the route may delay, hide or break the two dots.

## Who it is for

Both of us, one-handed on a phone, usually when one is out and the other is deciding whether to go and meet them.

## Constraints

- It costs nothing to run.
- It works on one iPhone and one Android.
- No location history is kept, and routes are not stored.
- The route does not rely on an outside route service, which could fail or limit us.
- Routes cover all of NSW, and matter most in Sydney, where we will mostly use them.
- Turning sharing off still means off: no dot, no route and no directions to that person.

## Out of scope

- Location history, driving reports, arrival alerts and place names.
- Turn-by-turn navigation inside HomeSync, and live traffic.
- Public transport and cycling.
- A route to home, which was suggested but not asked for.
- Swiping the card; it opens and closes with a tap.
