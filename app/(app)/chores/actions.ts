"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { updateTag } from "next/cache";
import { getDb } from "@/db";
import { chores, choreCompletions } from "@/db/schema";
import { getHouseholdId, getCurrentUserId } from "@/lib/household";
import { scoreChoreLoad, type Rating0to3 } from "@/lib/chore-load";
import { resolveDueDate, getSnoozeUntil, type SnoozeChoice } from "@/lib/chore-decay";
import { CACHE_TAGS, getHouseholdMembers, getRecentCompletions } from "@/lib/queries";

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
  // The owner is only ever a current member of this household.
  const members = input.nextTurnUserId ? await getHouseholdMembers() : [];
  const chosen = members.find((m) => m.id === input.nextTurnUserId);
  const ownerId = chosen?.id ?? (await getCurrentUserId());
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CompleteChoreStatus = "saved" | "failed";
export type UndoChoreStatus = "undone" | "changed";

/**
 * Marks a chore done: records the completion and moves the chore's own last-done fields
 * in one atomic batch.
 * Completing clears any snooze and any turn override, since both are about the next time round.
 * The completion id is made on the phone, so the caller can offer undo before this returns.
 */
export async function completeChore(
  id: string,
  completionId: string,
): Promise<CompleteChoreStatus> {
  if (!UUID.test(id) || !UUID.test(completionId)) return "failed";
  const householdId = await getHouseholdId();
  const userId = await getCurrentUserId();
  if (!householdId || !userId) return "failed";

  const [chore] = await getDb()
    .select({ intervalDays: chores.intervalDays })
    .from(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)))
    .limit(1);
  if (!chore) return "failed";

  const now = new Date();
  const nextDueAt =
    chore.intervalDays && chore.intervalDays > 0
      ? new Date(now.getTime() + chore.intervalDays * 86_400_000)
      : null;

  const db = getDb();
  await db.batch([
    db.insert(choreCompletions).values({
      id: completionId,
      choreId: id,
      householdId,
      completedById: userId,
      completedAt: now,
    }),
    db
      .update(chores)
      .set({
        lastCompletedAt: now,
        lastCompletedById: userId,
        nextDueAt,
        snoozedUntil: null,
        nextTurnUserId: null,
      })
      .where(and(eq(chores.id, id), eq(chores.householdId, householdId))),
  ]);

  updateTag(CACHE_TAGS.chores);
  return "saved";
}

/**
 * Takes back a completion, but only while it is still the chore's latest one.
 * The chore goes back to the previous completion (or to never done) and its due date is
 * recomputed from that.
 * It does not bring back a snooze or turn override that completing cleared.
 *
 * The chore update and the completion delete are one SQL statement, and the delete only happens
 * if the update matched: the chore must still point at this completion, nothing newer may exist
 * and the snooze must be as it was read. If the partner completed in the meantime, nothing
 * changes and the result is "changed".
 */
export async function undoCompleteChore(
  id: string,
  completionId: string,
): Promise<UndoChoreStatus> {
  if (!UUID.test(id) || !UUID.test(completionId)) return "changed";
  const householdId = await getHouseholdId();
  if (!householdId) return "changed";

  const db = getDb();
  const [chore] = await db
    .select()
    .from(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)))
    .limit(1);
  if (!chore) return "changed";

  const [, previous] = await db
    .select()
    .from(choreCompletions)
    .where(and(eq(choreCompletions.choreId, id), eq(choreCompletions.householdId, householdId)))
    .orderBy(desc(choreCompletions.completedAt))
    .limit(2);

  const lastCompletedAt = previous?.completedAt ?? null;
  const nextDueAt = resolveDueDate({
    intervalDays: chore.intervalDays,
    lastCompletedAt,
    createdAt: chore.createdAt,
    snoozedUntil: chore.snoozedUntil,
  });

  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const result = await db.execute(sql`
    WITH upd AS (
      UPDATE chores
      SET last_completed_at = ${iso(lastCompletedAt)}::timestamp,
          last_completed_by_id = ${previous?.completedById ?? null}::uuid,
          next_due_at = ${iso(nextDueAt)}::timestamp
      WHERE id = ${id}::uuid
        AND household_id = ${householdId}::uuid
        AND last_completed_at = (
          SELECT completed_at FROM chore_completions
          WHERE id = ${completionId}::uuid AND chore_id = ${id}::uuid
            AND household_id = ${householdId}::uuid)
        AND last_completed_by_id IS NOT DISTINCT FROM (
          SELECT completed_by_id FROM chore_completions WHERE id = ${completionId}::uuid)
        AND snoozed_until IS NOT DISTINCT FROM ${iso(chore.snoozedUntil)}::timestamp
        AND NOT EXISTS (
          SELECT 1 FROM chore_completions newer
          WHERE newer.chore_id = ${id}::uuid
            AND newer.completed_at > (
              SELECT completed_at FROM chore_completions WHERE id = ${completionId}::uuid))
      RETURNING id
    )
    DELETE FROM chore_completions
    WHERE id = ${completionId}::uuid
      AND chore_id = ${id}::uuid
      AND household_id = ${householdId}::uuid
      AND EXISTS (SELECT 1 FROM upd)
    RETURNING id
  `);

  if (result.rows.length === 0) return "changed";
  updateTag(CACHE_TAGS.chores);
  return "undone";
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

/** The last few completions of a chore, for its sheet's "Recently done" list. */
export async function listRecentCompletions(choreId: string) {
  return getRecentCompletions(choreId, 5);
}

export async function deleteChore(id: string) {
  const householdId = await getHouseholdId();
  if (!householdId) return;
  await getDb()
    .delete(chores)
    .where(and(eq(chores.id, id), eq(chores.householdId, householdId)));
  updateTag(CACHE_TAGS.chores);
}
