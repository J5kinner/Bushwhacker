/**
 * Import a recipe from any site that publishes schema.org Recipe JSON-LD
 * (most do). Parsing the HTML is pure (unit-testable); only `fetchRecipe`
 * touches the network, and because it fetches user-supplied URLs from our
 * server it refuses anything that resolves to a private or local address.
 */
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import zlib from "node:zlib";

export type ImportedRecipe = {
  title: string;
  url: string;
  ingredients: string[];
};

/** Raised for any user-facing import failure (bad URL, no recipe found…). */
export class RecipeImportError extends Error {}

const NO_RECIPE_MESSAGE = "Couldn't find a recipe on that page.";
const UNREACHABLE_MESSAGE =
  "Couldn't open that link. Check it and try again.";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 3;

// Query parameters that only track where a click came from. Everything else
// is kept, because some sites identify the recipe in the query string
// (e.g. `?recipe_id=123`).
const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "ref",
  "ref_src",
]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

/**
 * Validate and canonicalise a pasted recipe URL: http(s) only, always stored
 * as https, with fragments and tracking parameters dropped so the same recipe
 * always stores as the same URL.
 * Other query parameters are kept (some sites put the recipe id there) —
 * except on recipetineats.com, where the whole query is dropped so URLs saved
 * before any site was allowed still dedupe identically.
 */
export function canonicaliseRecipeUrl(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    throw new RecipeImportError("That doesn't look like a valid link.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new RecipeImportError("Recipe links must start with https://");
  }
  if (parsed.username || parsed.password) {
    throw new RecipeImportError("That doesn't look like a valid link.");
  }
  const host = parsed.host.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const isRecipeTinEats =
    hostname === "recipetineats.com" || hostname.endsWith(".recipetineats.com");

  let query = "";
  if (!isRecipeTinEats) {
    const kept = new URLSearchParams();
    for (const [name, value] of parsed.searchParams) {
      if (!isTrackingParam(name)) kept.append(name, value);
    }
    const text = kept.toString();
    if (text) query = `?${text}`;
  }
  return `https://${host}${parsed.pathname}${query}`;
}

// ---------------------------------------------------------------------------
// Address safety
// ---------------------------------------------------------------------------

function isBlockedIPv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return true;
  const [a, b, c] = parts;
  return (
    a === 0 || // "this" network
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local (incl. cloud metadata)
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 168) || // private
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast, reserved, broadcast
  );
}

// Expand an IPv6 address to its eight 16-bit groups (handles "::" and a
// trailing dotted IPv4 part). Returns null if it is not a valid address.
function expandIPv6(address: string): number[] | null {
  let text = address.split("%")[0].toLowerCase();
  const dotted = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const v4 = dotted[1].split(".").map(Number);
    if (v4.some((n) => n > 255)) return null;
    text =
      text.slice(0, -dotted[1].length) +
      ((v4[0] << 8) | v4[1]).toString(16) +
      ":" +
      ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const numbers = groups.map((g) => parseInt(g, 16));
  if (numbers.length !== 8 || numbers.some((n) => !(n >= 0 && n <= 0xffff))) {
    return null;
  }
  return numbers;
}

function isBlockedIPv6(address: string): boolean {
  const g = expandIPv6(address);
  if (!g) return true;
  if (g.every((n) => n === 0)) return true; // ::
  if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible: judge the embedded IPv4.
  if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isBlockedIPv4(
      `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`,
    );
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x64 && g[1] === 0xff9b) return true; // NAT64 can reach IPv4 hosts
  if (g[0] === 0x2002) return true; // 6to4 embeds an IPv4 address
  return false;
}

/** True for loopback, private, link-local and other non-public addresses. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isBlockedIPv4(address);
  if (family === 6) return isBlockedIPv6(address);
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  );
}

// Minimal entity decoding for the handful that appear in recipe JSON-LD text.
const NAMED_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#039;": "'",
  "&#39;": "'",
  "&nbsp;": " ",
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&[a-z]+;|&#\d+;/gi, (m) => NAMED_ENTITIES[m.toLowerCase()] ?? m);
}

function cleanText(text: string): string {
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

// A JSON-LD node's @type can be a string or an array ("Recipe", ["Recipe", …]).
function isRecipeNode(node: unknown): node is Record<string, unknown> {
  if (typeof node !== "object" || node === null) return false;
  const type = (node as Record<string, unknown>)["@type"];
  return Array.isArray(type) ? type.includes("Recipe") : type === "Recipe";
}

// Search a parsed JSON-LD document for the Recipe node: the node itself, an
// array of nodes, or nodes nested under an @graph wrapper.
function findRecipeNode(doc: unknown): Record<string, unknown> | null {
  if (isRecipeNode(doc)) return doc;
  if (Array.isArray(doc)) {
    for (const node of doc) {
      const found = findRecipeNode(node);
      if (found) return found;
    }
    return null;
  }
  if (typeof doc === "object" && doc !== null && "@graph" in doc) {
    return findRecipeNode((doc as Record<string, unknown>)["@graph"]);
  }
  return null;
}

// `name`, falling back to `headline` (some sites reuse Article fields).
function recipeTitle(recipe: Record<string, unknown>): string {
  for (const field of [recipe.name, recipe.headline]) {
    if (typeof field === "string" && cleanText(field)) return cleanText(field);
  }
  return "Untitled recipe";
}

/**
 * Pull the recipe title and ingredient list out of a recipe page's HTML via
 * its schema.org Recipe JSON-LD. Returns null when the page has none.
 */
export function parseRecipeHtml(
  html: string,
): { title: string; ingredients: string[] } | null {
  const scripts = html.matchAll(
    /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const [, json] of scripts) {
    let doc: unknown;
    try {
      doc = JSON.parse(json);
    } catch {
      continue;
    }
    const recipe = findRecipeNode(doc);
    if (!recipe) continue;

    // `ingredients` is the legacy (data-vocabulary.org) spelling.
    const rawIngredients = recipe.recipeIngredient ?? recipe.ingredients;
    const list = Array.isArray(rawIngredients)
      ? rawIngredients
      : typeof rawIngredients === "string"
        ? [rawIngredients]
        : [];
    const ingredients = list
      .filter((i): i is string => typeof i === "string")
      .map(cleanText)
      .filter(Boolean);
    if (ingredients.length === 0) continue;

    return { title: recipeTitle(recipe), ingredients };
  }
  return null;
}

// The connection's own DNS lookup validates every resolved address, so the
// address we check is the address we connect to (no DNS-rebinding gap).
const safeLookup: typeof dnsLookup = ((
  hostname: string,
  options: unknown,
  callback: (...args: unknown[]) => void,
) => {
  dnsLookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (addresses.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(new RecipeImportError(UNREACHABLE_MESSAGE));
    }
    const wantsAll =
      typeof options === "object" && options !== null && "all" in options &&
      (options as { all?: boolean }).all;
    if (wantsAll) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}) as typeof dnsLookup;

type FetchedPage = { status: number; location?: string; html?: string };

function readBody(res: IncomingMessage): Promise<string> {
  const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
  let stream: NodeJS.ReadableStream = res;
  if (encoding === "gzip" || encoding === "x-gzip") {
    stream = res.pipe(zlib.createGunzip());
  } else if (encoding === "deflate") {
    stream = res.pipe(zlib.createInflate());
  } else if (encoding === "br") {
    stream = res.pipe(zlib.createBrotliDecompress());
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        res.destroy();
        reject(new RecipeImportError("That page is too large to import."));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", () => reject(new RecipeImportError(UNREACHABLE_MESSAGE)));
  });
}

// One request, no redirect following. Rejects with RecipeImportError.
function fetchOnce(url: URL): Promise<FetchedPage> {
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = send(
      url,
      {
        method: "GET",
        lookup: safeLookup,
        timeout: FETCH_TIMEOUT_MS,
        headers: {
          // Some hosts reject requests without a browser-ish UA.
          "user-agent":
            "Mozilla/5.0 (compatible; HomeSync/1.0; +https://github.com/J5kinner/Bushwhacker)",
          accept: "text/html,application/xhtml+xml",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, location: String(res.headers.location ?? "") });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          resolve({ status });
          return;
        }
        const type = String(res.headers["content-type"] ?? "").toLowerCase();
        if (!type.includes("text/html") && !type.includes("application/xhtml")) {
          res.resume();
          reject(new RecipeImportError(NO_RECIPE_MESSAGE));
          return;
        }
        const length = Number(res.headers["content-length"]);
        if (length > MAX_BODY_BYTES) {
          res.resume();
          reject(new RecipeImportError("That page is too large to import."));
          return;
        }
        readBody(res).then((html) => resolve({ status, html }), reject);
      },
    );
    // `timeout` only covers idleness; this bounds the whole request.
    const deadline = setTimeout(() => req.destroy(), FETCH_TIMEOUT_MS);
    req.on("timeout", () => req.destroy());
    req.on("close", () => clearTimeout(deadline));
    req.on("error", (e) =>
      reject(
        e instanceof RecipeImportError ? e : new RecipeImportError(UNREACHABLE_MESSAGE),
      ),
    );
    req.end();
  });
}

// Reject non-public targets before connecting. Hostnames are re-checked by
// `safeLookup` at connect time; IP literals skip DNS so are checked here.
function assertPublicTarget(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new RecipeImportError("Recipe links must start with https://");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? isBlockedAddress(host) : isBlockedHostname(host)) {
    throw new RecipeImportError(UNREACHABLE_MESSAGE);
  }
}

/** Fetch a recipe page from any public site and parse it. Throws RecipeImportError. */
export async function fetchRecipe(input: string): Promise<ImportedRecipe> {
  const url = canonicaliseRecipeUrl(input);

  let current = new URL(url);
  for (let hop = 0; ; hop++) {
    assertPublicTarget(current);
    const page = await fetchOnce(current);
    if (page.status >= 300 && page.status < 400) {
      if (hop >= MAX_REDIRECTS || !page.location) {
        throw new RecipeImportError("That link redirects too many times.");
      }
      try {
        current = new URL(page.location, current);
      } catch {
        throw new RecipeImportError(UNREACHABLE_MESSAGE);
      }
      continue;
    }
    if (page.html === undefined) {
      throw new RecipeImportError(
        `That site responded with ${page.status}. Check the link and try again.`,
      );
    }
    const parsed = parseRecipeHtml(page.html);
    if (!parsed) throw new RecipeImportError(NO_RECIPE_MESSAGE);
    return { ...parsed, url };
  }
}
