import { createHash, timingSafeEqual } from "node:crypto";
import { mealReminder } from "@/lib/meal-reminder";
import { addDays, todayInTimeZone } from "@/lib/meal-week";
import { isPushConfigured, sendPushToUsers } from "@/lib/push";
import { getHouseholdMembers, getHouseholdTimezone, getMealPlans } from "@/lib/queries";

/** Hashed first, because timingSafeEqual throws when the lengths differ. */
function matches(provided: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

/**
 * Reminds whoever is cooking, once a day at 4pm. Called by the schedule in vercel.json, which
 * sends `Authorization: Bearer <CRON_SECRET>` (ADR 0017).
 *
 * Nothing records that a reminder was sent: a rare duplicate delivery repeats a notification,
 * which is not worth a table.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get("authorization") ?? "";
  if (!secret || !matches(provided, `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorised." }, { status: 401 });
  }
  // A failure rather than a quiet success, so the run shows up as failed in Vercel.
  if (!isPushConfigured()) {
    return Response.json({ error: "Push is not configured." }, { status: 503 });
  }

  const [members, timezone] = await Promise.all([getHouseholdMembers(), getHouseholdTimezone()]);
  const today = todayInTimeZone(timezone, new Date());
  const tomorrow = addDays(today, 1);
  const meals = await getMealPlans(today, tomorrow);

  const due = members.flatMap(({ id }) => {
    const reminder = mealReminder(id, meals, today, tomorrow);
    return reminder ? [{ id, reminder }] : [];
  });
  await Promise.all(
    due.map(({ id, reminder }) => sendPushToUsers([id], { ...reminder, url: "/recipes" })),
  );
  return Response.json({ reminded: due.length });
}
