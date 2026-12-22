import { after, test } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import {
  canonicaliseRecipeUrl,
  fetchRecipe,
  isBlockedAddress,
  parseRecipeHtml,
  RecipeImportError,
} from "./recipe-import.ts";

function ldPage(json: unknown): string {
  return `<html><head><script type="application/ld+json">${JSON.stringify(
    json,
  )}</script></head><body></body></html>`;
}

test("canonicaliseRecipeUrl keeps the path, drops query and hash", () => {
  assert.equal(
    canonicaliseRecipeUrl(
      "https://www.recipetineats.com/thai-grilled-chicken-gai-yang/?utm_source=x#steps",
    ),
    "https://www.recipetineats.com/thai-grilled-chicken-gai-yang/",
  );
});

test("canonicaliseRecipeUrl drops the whole query on recipetineats.com", () => {
  assert.equal(
    canonicaliseRecipeUrl("https://recipetineats.com/x/?p=1&print=1"),
    "https://recipetineats.com/x/",
  );
});

test("canonicaliseRecipeUrl accepts other sites and upgrades http", () => {
  assert.equal(
    canonicaliseRecipeUrl("http://www.bbcgoodfood.com/recipes/x#top"),
    "https://www.bbcgoodfood.com/recipes/x",
  );
});

test("canonicaliseRecipeUrl keeps non-tracking query, drops tracking", () => {
  assert.equal(
    canonicaliseRecipeUrl(
      "https://example.com/recipe.php?id=42&utm_source=a&fbclid=b&gclid=c",
    ),
    "https://example.com/recipe.php?id=42",
  );
});

test("canonicaliseRecipeUrl rejects non-http schemes and credentials", () => {
  assert.throws(() => canonicaliseRecipeUrl("file:///etc/passwd"), RecipeImportError);
  assert.throws(() => canonicaliseRecipeUrl("ftp://example.com/x"), RecipeImportError);
  assert.throws(
    () => canonicaliseRecipeUrl("https://user:pw@example.com/x"),
    RecipeImportError,
  );
});

test("isBlockedAddress blocks private, loopback and link-local IPv4", () => {
  for (const ip of [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1",
    "192.0.2.1", "198.51.100.7", "203.0.113.9",
  ]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
});

test("isBlockedAddress allows public IPv4", () => {
  for (const ip of ["8.8.8.8", "172.32.0.1", "93.184.216.34"]) {
    assert.equal(isBlockedAddress(ip), false, ip);
  }
});

test("isBlockedAddress blocks private IPv6 and mapped IPv4", () => {
  for (const ip of [
    "::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "64:ff9b:1::1", "2001::1",
  ]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
});

test("isBlockedAddress allows public IPv6", () => {
  assert.equal(isBlockedAddress("2606:4700:4700::1111"), false);
  assert.equal(isBlockedAddress("::ffff:8.8.8.8"), false);
});

test("canonicaliseRecipeUrl rejects text that is not a URL", () => {
  assert.throws(() => canonicaliseRecipeUrl("gai yang"), RecipeImportError);
});

test("parseRecipeHtml reads a plain Recipe node", () => {
  const html = ldPage({
    "@type": "Recipe",
    name: "Thai Grilled Chicken",
    recipeIngredient: ["1 kg chicken thighs", "2 tbsp fish sauce"],
  });
  assert.deepEqual(parseRecipeHtml(html), {
    title: "Thai Grilled Chicken",
    ingredients: ["1 kg chicken thighs", "2 tbsp fish sauce"],
  });
});

test("parseRecipeHtml finds the Recipe inside an @graph wrapper", () => {
  const html = ldPage({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Article", name: "Post" },
      {
        "@type": ["Recipe"],
        name: "Gai Yang",
        recipeIngredient: ["1 lemongrass stalk"],
      },
    ],
  });
  assert.deepEqual(parseRecipeHtml(html), {
    title: "Gai Yang",
    ingredients: ["1 lemongrass stalk"],
  });
});

test("parseRecipeHtml decodes entities and collapses whitespace", () => {
  const html = ldPage({
    "@type": "Recipe",
    name: "Nagi&#039;s  Chicken &amp; Rice",
    recipeIngredient: ["2 tbsp  fish&nbsp;sauce "],
  });
  assert.deepEqual(parseRecipeHtml(html), {
    title: "Nagi's Chicken & Rice",
    ingredients: ["2 tbsp fish sauce"],
  });
});

test("parseRecipeHtml skips malformed JSON-LD blocks and keeps looking", () => {
  const html =
    `<script type="application/ld+json">{not json}</script>` +
    ldPage({
      "@type": "Recipe",
      name: "Soup",
      recipeIngredient: ["1 onion"],
    });
  assert.equal(parseRecipeHtml(html)?.title, "Soup");
});

test("parseRecipeHtml returns null when no recipe is present", () => {
  const html = ldPage({ "@type": "Article", name: "Just a post" });
  assert.equal(parseRecipeHtml(html), null);
});

test("parseRecipeHtml ignores a Recipe node with no usable ingredients", () => {
  const html = ldPage({ "@type": "Recipe", name: "Empty", recipeIngredient: [] });
  assert.equal(parseRecipeHtml(html), null);
});

test("parseRecipeHtml reads a top-level array of nodes", () => {
  const html = ldPage([
    { "@type": "WebSite", name: "Site" },
    { "@type": "Recipe", name: "Array Soup", recipeIngredient: ["1 leek"] },
  ]);
  assert.deepEqual(parseRecipeHtml(html), {
    title: "Array Soup",
    ingredients: ["1 leek"],
  });
});

test("parseRecipeHtml accepts @type as an array containing Recipe", () => {
  const html = ldPage({
    "@type": ["Article", "Recipe"],
    name: "Multi",
    recipeIngredient: ["2 eggs"],
  });
  assert.equal(parseRecipeHtml(html)?.title, "Multi");
});

test("parseRecipeHtml finds the Recipe in a later script block", () => {
  const html =
    `<script type="application/ld+json">${JSON.stringify({
      "@type": "Organization",
      name: "Org",
    })}</script>` +
    `<script type='application/ld+json'>${JSON.stringify({
      "@type": "Recipe",
      name: "Second Block",
      recipeIngredient: ["1 apple"],
    })}</script>`;
  assert.equal(parseRecipeHtml(html)?.title, "Second Block");
});

test("parseRecipeHtml reads the legacy `ingredients` field", () => {
  const html = ldPage({
    "@type": "Recipe",
    name: "Old School",
    ingredients: ["1 cup flour"],
  });
  assert.deepEqual(parseRecipeHtml(html)?.ingredients, ["1 cup flour"]);
});

test("parseRecipeHtml falls back to headline, then a default title", () => {
  const withHeadline = ldPage({
    "@type": "Recipe",
    headline: "From Headline",
    recipeIngredient: ["1 egg"],
  });
  assert.equal(parseRecipeHtml(withHeadline)?.title, "From Headline");
  const bare = ldPage({ "@type": "Recipe", recipeIngredient: ["1 egg"] });
  assert.equal(parseRecipeHtml(bare)?.title, "Untitled recipe");
});

test("parseRecipeHtml skips a Recipe without ingredients in favour of a later one", () => {
  const html =
    ldPage({ "@type": "Recipe", name: "Empty", recipeIngredient: [] }) +
    ldPage({ "@type": "Recipe", name: "Full", recipeIngredient: ["1 egg"] });
  assert.equal(parseRecipeHtml(html)?.title, "Full");
});

// --- Network path, against a local server -------------------------------

const recipePage = `<script type="application/ld+json">${JSON.stringify({
  "@type": "Recipe",
  name: "Local Soup",
  recipeIngredient: ["1 onion"],
})}</script>`;

const servers: Server[] = [];
async function serve(
  handler: Parameters<typeof createServer>[1],
): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
after(() => {
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
});

// Treat only 127.0.0.2 as blocked so the loopback test server is reachable.
const local = {
  anyPort: true,
  isBlocked: (ip: string) => ip === "127.0.0.2",
  timeoutMs: 400,
  maxBytes: 10_000,
};

test("fetchRecipe reads a recipe from a local server", async () => {
  const base = await serve((_, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(recipePage);
  });
  assert.equal((await fetchRecipe(`${base}/r`, local)).title, "Local Soup");
});

test("fetchRecipe re-checks redirect hops and refuses a blocked host", async () => {
  const base = await serve((_, res) => {
    const port = (servers[servers.length - 1].address() as AddressInfo).port;
    res.writeHead(302, { location: `http://127.0.0.2:${port}/` });
    res.end();
  });
  await assert.rejects(() => fetchRecipe(`${base}/`, local), /Couldn't open/);
});

test("fetchRecipe follows a safe redirect but stops after too many", async () => {
  const base = await serve((_, res) => {
    res.writeHead(302, { location: "/again" });
    res.end();
  });
  await assert.rejects(() => fetchRecipe(`${base}/`, local), /redirects too many/);
});

test("fetchRecipe says couldn't open for a redirect with no Location", async () => {
  const base = await serve((_, res) => {
    res.writeHead(302);
    res.end();
  });
  await assert.rejects(() => fetchRecipe(`${base}/`, local), /Couldn't open/);
});

test("fetchRecipe refuses an oversized body", async () => {
  const base = await serve((_, res) => {
    res.setHeader("content-type", "text/html");
    res.write("x".repeat(6_000));
    res.end("y".repeat(6_000));
  });
  await assert.rejects(() => fetchRecipe(`${base}/`, local), /too large/);
});

test("fetchRecipe refuses a gzip bomb", async () => {
  const base = await serve((_, res) => {
    res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
    res.end(zlib.gzipSync(Buffer.alloc(5_000_000, "a")));
  });
  await assert.rejects(() => fetchRecipe(`${base}/`, local), /too large/);
});

test("fetchRecipe refuses a non-HTML content type", async () => {
  const base = await serve((_, res) => {
    res.setHeader("content-type", "application/pdf");
    res.end(recipePage);
  });
  await assert.rejects(() => fetchRecipe(`${base}/`, local), RecipeImportError);
});

test("fetchRecipe times out on a stalled gzip body", async () => {
  const base = await serve((_, res) => {
    res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
    res.write(zlib.gzipSync("<html>").subarray(0, 5)); // never finishes
  });
  const started = Date.now();
  await assert.rejects(() => fetchRecipe(`${base}/`, local), /too long/);
  assert.ok(Date.now() - started < 3_000);
});

test("fetchRecipe refuses non-default ports", async () => {
  await assert.rejects(
    () => fetchRecipe("https://example.com:8443/x"),
    /Couldn't open/,
  );
});
