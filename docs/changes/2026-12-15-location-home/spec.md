# Location home — spec

## Data

The household's home is `households.home_latitude` and `households.home_longitude`, added in migration 0015 (see the [schema batch spec](../2026-12-15-schema-and-housekeeping/spec.md)).
Both are nullable and always written together, so either being null means "not set".
This change adds no migration.

## Setting home

- Settings gets a "Home" section with "Use my current location as home" and "Clear".
- Geolocation is requested only on tap, with high accuracy, because the point is stored and a coarse fix would pin home streets away.
- The `setHome` server action in `app/(app)/settings/actions.ts` requires a signed-in household member, validates latitude in [-90, 90] and longitude in [-180, 180], and writes both columns for that household only.
  `null` clears both.

## Saying something human

The pure logic lives in `lib/home.ts`, reusing `distanceBetween` from `lib/proximity.ts`.

- A member is "At home" when their distance to home is at most 150 m plus the fix's reported accuracy.
  A missing accuracy counts as exact.
- A fix reporting accuracy worse than 300 m never claims "At home", whatever its distance.
  Without the cap, a wifi-derived fix a kilometre wide would widen the radius until most of the suburb read as home.
  Such a fix shows the distance instead.
- Otherwise the row reads "350 m from home" (whole metres under 1 km) or "2.4 km from home" (one decimal from 1 km).
- With no home set, the row shows a "Set home in Settings" link where the coordinates were.
- Accuracy and battery are unchanged.

## Map

When home is set, the map draws an amber house marker labelled "Home", in the same CSS-drawn style as the member pins.
Map framing is unchanged, except that with home set and no one plottable the map centres on home.

## Tests

`lib/home.test.mts` covers the radius boundary, accuracy widening, the accuracy cap, missing accuracy, distance formatting, and coordinate validation.
