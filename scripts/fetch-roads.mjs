/**
 * Puts the road data file where the app can bundle it, before `next build`.
 *
 * The file lives in Vercel's private file storage (ADR 0018). It is copied into
 * the app here so that nothing has to be fetched when someone asks for a route.
 *
 * Never fails the build: without the file the app works, just without routes.
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { get } from "@vercel/blob";

// Change both when the roads are rebuilt; see the README.
const PATHNAME = "roads/nsw-2026-12-23-cf0c1382cab9.bin";
const SHA256 = "cf0c1382cab956cdd8cf3b8400986a7e63caaf05cdb6d8874a7bc9704db0382a";

const TARGET = "data/roads.bin";
// Vercel keeps this folder between builds, so most builds download nothing.
const CACHED = `.next/cache/${PATHNAME}`;

const isRight = (bytes) => createHash("sha256").update(bytes).digest("hex") === SHA256;
const has = (path) => existsSync(path) && isRight(readFileSync(path));

function save(path, write) {
  mkdirSync(dirname(path), { recursive: true });
  write();
}

try {
  if (has(TARGET)) {
    console.log("Road data: already in place");
  } else if (has(CACHED)) {
    save(TARGET, () => copyFileSync(CACHED, TARGET));
    console.log("Road data: copied from the build cache");
  } else if (!process.env.BLOB_READ_WRITE_TOKEN) {
    console.warn("Road data: no storage access here, so building without routes");
  } else {
    const file = await get(PATHNAME, { access: "private", abortSignal: AbortSignal.timeout(60_000) });
    if (!file?.stream) throw new Error(`${PATHNAME} was not found`);
    const bytes = Buffer.from(await new Response(file.stream).arrayBuffer());
    if (!isRight(bytes)) throw new Error("the download does not match its checksum");
    save(CACHED, () => writeFileSync(CACHED, bytes));
    save(TARGET, () => writeFileSync(TARGET, bytes));
    console.log(`Road data: downloaded ${(bytes.length / 1e6).toFixed(0)} MB`);
  }
} catch (error) {
  console.warn(`Road data: ${error.message}, so building without routes`);
}
