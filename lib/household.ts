import { cache } from "react";
import { sql } from "drizzle-orm";
import type { Session } from "next-auth";
import { getDb, isDbConfigured } from "@/db";
import { households, users } from "@/db/schema";
import { auth } from "@/auth";
import { isAllowedEmail } from "@/lib/allowed-emails";

// The household id never changes once seeded, so remember it for the lifetime
// of the server instance. Never caches null — an unseeded DB keeps retrying.
let knownHouseholdId: string | null = null;

/**
 * The only household row, whoever is asking. Private to this file: everything
 * else goes through getHouseholdId, which checks the session first.
 *
 * Wrapped in React cache() so concurrent queries in one request share a single
 * lookup instead of each paying their own Neon round trip.
 */
const findHouseholdId = cache(async (): Promise<string | null> => {
  if (knownHouseholdId) return knownHouseholdId;
  if (!isDbConfigured()) return null;
  const [h] = await getDb()
    .select({ id: households.id })
    .from(households)
    .limit(1);
  if (h?.id) knownHouseholdId = h.id;
  return h?.id ?? null;
});

/**
 * The current household, for a signed-in household account only.
 *
 * Pages and actions reach household data through this or getCurrentUserId, so
 * they stay protected even if a request gets past proxy.ts. API routes have no
 * session and must do their own check. This reads only the session cookie and
 * the allowlist, so it costs no query.
 *
 * Returns null when the caller is not allowed, or when the DB is unconfigured or
 * unseeded, so read paths can degrade to an empty state instead of throwing —
 * and so write actions can fail closed by returning early rather than throwing a
 * 500 at the user. For the setup cases the page's SetupNotice explains what is
 * missing.
 */
export const getHouseholdId = cache(async (): Promise<string | null> => {
  const session = await auth();
  if (!isAllowedEmail(session?.user?.email)) return null;
  return findHouseholdId();
});

// A member's id never changes once seeded either, and the membership check now
// runs on every page render, so remember the ids we resolve for the lifetime of
// the server instance (two entries, this being a two-person household). Never
// caches a miss — an unseeded DB keeps retrying.
const knownUserIds = new Map<string, string>();

/**
 * The signed-in user, mapped from the session email to a `users` row.
 * Email comparison is case-insensitive (Gmail normalises case).
 *
 * Null means the account is not (or no longer) on the ALLOWED_EMAILS allowlist,
 * or that it is but nobody seeded a row for it. Callers that need
 * an owner (chores) return early on null instead of throwing.
 *
 * Accepts an already-resolved session for callers that have already called
 * `auth()` themselves, so the session isn't fetched twice in one request.
 */
export async function getCurrentUserId(
  session?: Session | null,
): Promise<string | null> {
  const resolvedSession = session !== undefined ? session : await auth();
  const email = resolvedSession?.user?.email?.toLowerCase();
  if (!email || !isAllowedEmail(email)) return null;
  const known = knownUserIds.get(email);
  if (known) return known;
  if (!isDbConfigured()) return null;
  const [u] = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);
  if (u?.id) knownUserIds.set(email, u.id);
  return u?.id ?? null;
}

/**
 * The ways a deployment can be half-configured, in the order they must be fixed.
 * Each has a different cause and a different fix, so they are reported
 * separately — see SetupNotice for the wording shown on screen.
 */
export type SetupIssue = "no-database" | "no-household" | "not-a-member";

/**
 * Which setup step is missing, or null when the deployment is ready. Feature
 * pages call this and render a SetupNotice, so a preview deployment with an
 * unseeded database explains itself instead of quietly saving nothing.
 */
export async function getSetupIssue(): Promise<SetupIssue | null> {
  if (!isDbConfigured()) return "no-database";
  if (!(await findHouseholdId())) return "no-household";
  if (!(await getCurrentUserId())) return "not-a-member";
  return null;
}
