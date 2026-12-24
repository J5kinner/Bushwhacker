# Location full-screen map — spec

- **Date:** 2026-12-24
- **Status:** approved for PR 1; the route trial passed on 2026-12-24

## Screen

The map fills the space above the bottom nav, in the app's existing `max-w-md` column.
A card sits over the bottom of it and has four states:

| State | Shows |
| --- | --- |
| Glance | The other person's dot colour, name, home status, age of position and battery, with "Directions" and, from PR 3, "Show route" |
| Details | Glance, plus accuracy, your own row, the sharing switch and the existing proximity meter |
| Directions | "Apple Maps", "Google Maps" and "Cancel" |
| Route (PR 3) | Drive/Walk toggle, time, distance, age of their position, "Hide route" and "Directions" |

- The handle is a button with `aria-expanded` that switches between Glance and Details.
- If your own sharing is off, Glance says so, because the switch is now one tap away.
- If the other person has no usable position, Glance says why and both action buttons are hidden.
- "Usable" means sharing is on and coordinates exist.
  A stored position with sharing off is never drawn, routed or linked to.

## Map

- Leaflet and the OpenStreetMap tiles stay, and attribution stays visible at the top of the map.
  The tiles are light in both themes.
- The two coloured dots and their name labels stay as they are today, and are drawn before anything else.
  If the map pictures fail to load, the dots still show on a plain background.
- Colour now follows the member's place in the full member list, so it does not change when the other person stops sharing.
- Old dots are not faded; the card gives the age.
  The proximity meter used to grey out old readings, and that was dropped because nearly every reading was old.
- When you are both in the same place, the dots are nudged apart so both can be seen, and the more northern name sits above its dot and the other below.
- The map fits both people when it opens and when the set of people shown changes.
  A new position moves the dot without moving the map.
  The recentre button fits everyone again.
- Fitting allows for the card's height, so no dot sits underneath it.

## Directions

Both are plain links with no key, and leave out the start so the maps app uses the phone's own position.

| App | Link |
| --- | --- |
| Google Maps | `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>` |
| Apple Maps | `https://maps.apple.com/directions?destination=<lat>,<lng>` |

- The maps app chooses how to travel.
  From PR 3, opening Directions from the route view adds `travelmode` (Google) or `mode` (Apple), set to `driving` or `walking`.
- This Apple format needs iOS 18.4 or later.
- Sources: [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started), [Apple unified Maps URLs](https://developer.apple.com/documentation/mapkit/unified-map-urls).

## Route

Routes are calculated on HomeSync's own server from prepared road data, reading only the squares each trip needs; see [ADR 0018](../../decisions/0018-calculate-routes-ourselves.md).
The trial in PR 2 passed, so this section goes ahead in PR 3.

- The dots never wait for a route: it is requested only on tap, after the map is drawn.
- A `getRoute(mode)` Server Action accepts only `"driving"` or `"walking"`, and reads both positions from the database.
- It returns a route (points, metres, seconds, how far each person is from the route, and the two positions used) or one of `no-position`, `outside-area`, `too-far` (walks over 40 km in a straight line), `no-route` or `unavailable`.
- Nothing is stored, and positions are not logged.
- Driving is selected first.
  Changing the toggle asks again, and a late reply for the other mode is ignored.
- Driving is a solid line and walking is dotted, so the difference does not rely on colour.
- Time is worded "About 18 min" or "About 1 h 20 min", and driving adds "without live traffic".
- If either person moves while a route is showing, the card offers "Update route".
- On any failure the dots and Directions still work, and the card says why there is no route.

## Data

No schema change and no migration.
