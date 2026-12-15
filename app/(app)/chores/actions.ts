"use server";

import { and, eq } from "drizzle-orm";
import { updateTag } from "next/cache";
import { getDb } from "@/db";
import { chores } from "@/db/schema";
import { getHouseholdId, getCurrentUserId } from "@/lib/household";
import { scoreChoreLoad, type Rating0to3 } from "@/lib/chore-load";
import { resolveDueDate, getSnoozeUntil, type SnoozeChoice } from "@/lib/chore-decay";
import { CACHE_TAGS, getHouseholdMembers } from "@/lib/queries";

// A chore needs both a seeded household and a household member to own the
// thinking for it (chores.owner_id is NOT NULL), so these writes fail closed on
// either missing piece rather than throwing a 500 at the user — the SetupNotice
// on the page says which step is missing.

const clamp = (n: number, max: number) =>
  Math.max(0, Math.min(max, Math.round(n)));

export interface AddChoreInput {
  title: string;
  anticipate?: number;
  identify?: number;
  decide?: number;
  monitor?: number;
  invisible?: boolean;
  fragmentation?: number;
  intervalDays?: number | null;
  nextTurnUserId?: string | null;
}

export interface UpdateChoreInput {
  title: string;
  anticipate?: number;
  identify?: number;
  decide?: number;
  monitor?: number;
  invisible?: boolean;
  fragmentation?: number;
  intervalDays?: number | null;
  /** Omit to leave the turn as it is; a member id sets an explicit "their turn" override. */
  nextTurnUserId?: string | null;
}

export async function addChore(input: AddChoreInput) {
  const title = input.title.trim();
  if (!title) return;

  const householdId = await getHouseholdId();
  const ownerId = input.nextTurnUserId ?? (await getCurrentUserId());
  if (!householdId || !ownerId) return;

  const ratings = {
    anticipate: clamp(input.anticipate ?? 0, 3) as Rating0to3,
    identify: clamp(input.identify ?? 0, 3) as Rating0to3,
    decide: clamp(input.decide ?? 0, 3) as Rating0to3,
    monitor: clamp(input.monitor ?? 0, 3) as Rating0to3,
    invisible: input.invisible ?? false,
    fragmentation: clamp(input.fragmentation ?? 0, 2) as 0 | 1 | 2,
  };
  const { score, band } = scoreChoreLoad(ratings);

  const intervalDays =
    input.intervalDays && input.intervalDays > 0
      ? clamp(input.intervalDays, 3650)
      : null;

  await getDb()
    .insert(chores)
    .values({
      householdId,
      ownerId,
      title,
      ...ratings,
      cliScore: score,
      cliBand: band,
      intervalDays,
      nextDueAt: intervalDays ? new Date() : null,
    });

  updateTag(CACHE_TAGS.chores);
}

export async function updateChore(id: string, input: UpdateChoreInput) {
  const title = input.title.trim();
  if (!title) return;

  const householdId = await getHouseholdId();
  if (!householdId) return;

  const [existing] = await getDb()
    .select()
    .from(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)))
    .limit(1);

  if (!existing) return;

  const ratings = {
    anticipate: clamp(input.anticipate ?? existing.anticipate, 3) as Rating0to3,
    identify: clamp(input.identify ?? existing.identify, 3) as Rating0to3,
    decide: clamp(input.decide ?? existing.decide, 3) as Rating0to3,
    monitor: clamp(input.monitor ?? existing.monitor, 3) as Rating0to3,
    invisible: input.invisible ?? existing.invisible,
    fragmentation: clamp(input.fragmentation ?? existing.fragmentation, 2) as 0 | 1 | 2,
  };
  const { score, band } = scoreChoreLoad(ratings);

  const intervalDays =
    input.intervalDays !== undefined
      ? input.intervalDays && input.intervalDays > 0
        ? clamp(input.intervalDays, 3650)
        : null
      : existing.intervalDays;

  let nextDueAt = existing.nextDueAt;
  if (intervalDays !== existing.intervalDays) {
    nextDueAt = resolveDueDate({ ...existing, intervalDays });
  }

  // The turn override only ever names a current member of this household.
  let nextTurnUserId = existing.nextTurnUserId;
  if (input.nextTurnUserId) {
    const members = await getHouseholdMembers();
    if (members.some((m) => m.id === input.nextTurnUserId)) {
      nextTurnUserId = input.nextTurnUserId;
    }
  }

  await getDb()
    .update(chores)
    .set({
      title,
      ...ratings,
      cliScore: score,
      cliBand: band,
      intervalDays,
      nextDueAt,
      nextTurnUserId,
    })
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)));

  updateTag(CACHE_TAGS.chores);
}

/** Completing clears any snooze and turn override: both were about this time round. */
export async function completeChore(id: string) {
  const householdId = await getHouseholdId();
  const userId = await getCurrentUserId();
  if (!householdId || !userId) return;

  const [chore] = await getDb()
    .select({ intervalDays: chores.intervalDays })
    .from(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)))
    .limit(1);
  if (!chore) return;

  const now = new Date();
  const nextDueAt =
    chore?.intervalDays && chore.intervalDays > 0
      ? new Date(now.getTime() + chore.intervalDays * 86_400_000)
      : null;

  await getDb()
    .update(chores)
    .set({ lastCompletedAt: now, lastCompletedById: userId, nextDueAt, snoozedUntil: null, nextTurnUserId: null })
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)));

  updateTag(CACHE_TAGS.chores);
}

/**
 * Pushes a chore's due date out ("Snooze 1 day / 3 days / 1 week") or skips this time round
 * (due again one interval from now).
 * Neither records a completion or moves the turn.
 */
export async function snoozeChore(id: string, choice: SnoozeChoice) {
  const householdId = await getHouseholdId();
  if (!householdId) return;

  const [chore] = await getDb()
    .select()
    .from(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)))
    .limit(1);
  if (!chore) return;

  const safeChoice: SnoozeChoice =
    choice.kind === "skip" ? choice : { kind: "days", days: clamp(choice.days, 30) || 1 };

  const snoozedUntil = getSnoozeUntil(safeChoice, chore);
  if (!snoozedUntil) return;

  await getDb()
    .update(chores)
    .set({ snoozedUntil, nextDueAt: resolveDueDate({ ...chore, snoozedUntil }) })
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)));

  updateTag(CACHE_TAGS.chores);
}

export async function deleteChore(id: string) {
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .delete(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)));
  updateTag(CACHE_TAGS.chores);
}
