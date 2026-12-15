# Import recipes from any site — spec

## Approach

Most recipe sites embed a schema.org `Recipe` as JSON-LD, which is what the importer already reads.
The change removes the recipetineats.com allowlist, hardens the parser, and makes the server-side fetch safe for arbitrary URLs.
No schema change.

## URL canonicalisation

- http(s) only; always stored as https; fragment dropped; URLs with embedded credentials rejected.
- Tracking parameters (`utm_*`, `fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid`, `mc_eid`, `igshid`, `ref`, `ref_src`) are dropped.
- Other query parameters are kept, because some sites identify the recipe by query string.
- On recipetineats.com the whole query is dropped, exactly as before, so already-saved URLs dedupe the same way.

## Parsing

Walks every `application/ld+json` block, top-level arrays and `@graph`, with `@type` as a string or array.
Reads `recipeIngredient` (or legacy `ingredients`); title from `name`, then `headline`, then "Untitled recipe".
A Recipe with no ingredients is skipped in favour of a later one.

## Fetch safety

- Hostnames like `localhost`, `.local` and `.internal` are refused, and IP literals are checked directly.
- DNS is resolved inside the connection's own `lookup`, and every resolved IPv4/IPv6 address must be public, so the address checked is the address used (no DNS-rebinding gap).
  Blocked: loopback, private, link-local, carrier-grade NAT, multicast/reserved, IPv6 unique-local/link-local, IPv4-mapped forms, NAT64 and 6to4.
- Redirects are followed manually, up to 3, re-checking every hop.
- 10 second total timeout; 3 MB cap (declared and actual, after decompression); HTML content types only.
- Uses `node:http`/`node:https` rather than `fetch`, since `fetch` offers no per-connection address check.

## UI

Placeholder becomes "Paste a recipe link…"; the empty state no longer names a site.

## Risks

Some sites block server requests or render recipes client-side; those get "Couldn't find a recipe on that page."
