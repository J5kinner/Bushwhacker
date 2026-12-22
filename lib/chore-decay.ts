/**
 * Upkeep chore decay calculations, urgency grouping, and turn-taking logic.
 *
 * Models chore freshness on an interval decay scale inspired by Tody and Sweepy.
 * Chores decay towards renewal based on elapsed time since last completed (or created).
 * Household turn-taking rotates automatically between the two household partners.
 */

export type ChoreUrgency = "overdue" | "due-soon" | "up-to-date" | "snoozed" | "one-off";

export interface ChoreDecayInput {
  intervalDays: number | null;
  lastCompletedAt: Date | string | null;
  createdAt: Date | string;
  /** Pushes the due date out; see {@link resolveDueDate}. Null or absent means not snoozed. */
  snoozedUntil?: Date | string | null;
}

export interface ChoreDecayResult {
  urgency: ChoreUrgency;
  ratio: number;
  percentage: number;
  daysRemaining: number | null;
  daysOverdue: number | null;
  label: string;
  dueDate: Date | null;
}

const MS_PER_DAY = 86_400_000;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sat 13 Dec", in the device's own timezone. */
export function formatShortDate(date: Date | string): string {
  const d = new Date(date);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/**
 * When a recurring chore is next due: one interval after it was last done (or created), unless a
 * snooze pushes that later.
 * A snooze that would pull the due date earlier than the natural one is ignored, so snoozing can
 * only ever defer a chore.
 * Null for a one-off chore, which has no due date.
 */
export function resolveDueDate(chore: ChoreDecayInput): Date | null {
  if (chore.intervalDays === null || chore.intervalDays <= 0) return null;
  const anchor = chore.lastCompletedAt ?? chore.createdAt;
  const natural = new Date(new Date(anchor).getTime() + chore.intervalDays * MS_PER_DAY);
  if (chore.snoozedUntil) {
    const snoozed = new Date(chore.snoozedUntil);
    if (snoozed.getTime() > natural.getTime()) return snoozed;
  }
  return natural;
}

export type SnoozeChoice = { kind: "days"; days: number } | { kind: "skip" };

/**
 * The instant a snooze lasts until, or null for a one-off chore (nothing to defer).
 * - "days": that long after the later of now and the current due date, so it always defers.
 * - "skip": one full interval from now (or the current due date if that is later), as if it had
 *   been done, without recording a completion.
 */
export function getSnoozeUntil(
  choice: SnoozeChoice,
  chore: ChoreDecayInput,
  now: Date = new Date(),
): Date | null {
  const due = resolveDueDate(chore);
  if (!due || chore.intervalDays === null) return null;
  if (choice.kind === "skip") {
    // Never earlier than an existing snooze, so skipping cannot pull a later snooze forward.
    const skipped = now.getTime() + chore.intervalDays * MS_PER_DAY;
    return new Date(Math.max(skipped, due.getTime()));
  }
  const base = Math.max(now.getTime(), due.getTime());
  return new Date(base + choice.days * MS_PER_DAY);
}

function formatSnoozeLabel(until: Date, now: Date): string {
  const days = (until.getTime() - now.getTime()) / MS_PER_DAY;
  const weekday = WEEKDAYS[until.getDay()];
  return days < 6
    ? `Snoozed until ${weekday}`
    : `Snoozed until ${weekday} ${until.getDate()} ${MONTHS[until.getMonth()]}`;
}
/**
 * Calculates decay ratio, urgency bracket, and human-readable timing labels
 * for a chore against a target date (defaulting to the current device instant).
 */
export function calculateChoreDecay(
  chore: ChoreDecayInput,
  now: Date = new Date(),
): ChoreDecayResult {
  if (chore.intervalDays === null || chore.intervalDays <= 0) {
    return {
      urgency: "one-off",
      ratio: 0,
      percentage: 0,
      daysRemaining: null,
      daysOverdue: null,
      label: chore.lastCompletedAt ? "Completed" : "One-off",
      dueDate: null,
    };
  }

  const dueDate = resolveDueDate(chore) as Date;
  const nowMs = now.getTime();
  const intervalMs = chore.intervalDays * MS_PER_DAY;
  // Decay runs from one interval before the due date, which is the last completion when there is
  // no snooze, and makes a chore whose snooze has ended fall due exactly at `snoozedUntil`.
  const anchorMs = dueDate.getTime() - intervalMs;

  const isSnoozed =
    chore.snoozedUntil &&
    dueDate.getTime() > nowMs &&
    dueDate.getTime() === new Date(chore.snoozedUntil).getTime();

  if (isSnoozed) {
    return {
      urgency: "snoozed",
      ratio: 0,
      percentage: 0,
      daysRemaining: Math.ceil((dueDate.getTime() - nowMs) / MS_PER_DAY),
      daysOverdue: null,
      label: formatSnoozeLabel(dueDate, now),
      dueDate,
    };
  }

  const elapsedMs = Math.max(0, nowMs - anchorMs);
  const elapsedDays = elapsedMs / MS_PER_DAY;
  const ratio = elapsedDays / chore.intervalDays;
  const percentage = Math.min(100, Math.max(0, Math.round(ratio * 100)));

  if (ratio >= 1.0) {
    const overdueDays = Math.max(1, Math.ceil((nowMs - dueDate.getTime()) / MS_PER_DAY));
    const label = overdueDays === 1 ? "1 day overdue" : `${overdueDays} days overdue`;

    return {
      urgency: "overdue",
      ratio,
      percentage: 100,
      daysRemaining: 0,
      daysOverdue: overdueDays,
      label,
      dueDate,
    };
  }

  const remainingDays = Math.max(0, Math.ceil((dueDate.getTime() - nowMs) / MS_PER_DAY));
  let label: string;
  if (remainingDays === 0) {
    label = "Due today";
  } else if (remainingDays === 1) {
    label = "Due tomorrow";
  } else {
    label = `Due in ${remainingDays} days`;
  }

  const urgency: ChoreUrgency = ratio >= 0.7 ? "due-soon" : "up-to-date";

  return {
    urgency,
    ratio,
    percentage,
    daysRemaining: remainingDays,
    daysOverdue: null,
    label,
    dueDate,
  };
}

export interface HouseholdMemberInfo {
  id: string;
  name: string;
}

export interface NextTurnResult {
  memberId: string | null;
  name: string;
  isCurrentUser: boolean;
  label: string;
}

/**
 * Derives whose turn it is next to complete the chore.
 *
 * For a two-person household:
 * - An explicit override (`nextTurnUserId`, naming a current member) wins.
 * - If last completed by partner A, next turn is partner B.
 * - If last completed by partner B, next turn is partner A.
 * - If never completed yet, defaults to the chore's thinking owner.
 * - Single-member household gracefully falls back to that lone member.
 */
export function getNextTurn(
  chore: {
    ownerId: string;
    lastCompletedById: string | null;
    nextTurnUserId?: string | null;
  },
  members: HouseholdMemberInfo[],
  currentUserId?: string | null,
): NextTurnResult {
  if (members.length === 0) {
    return {
      memberId: null,
      name: "Someone",
      isCurrentUser: false,
      label: "Turn: Someone",
    };
  }

  let nextMember: HouseholdMemberInfo;

  const override = chore.nextTurnUserId
    ? members.find((m) => m.id === chore.nextTurnUserId)
    : undefined;

  if (override) {
    nextMember = override;
  } else if (members.length === 1) {
    nextMember = members[0];
  } else if (chore.lastCompletedById) {
    const otherMember = members.find((m) => m.id !== chore.lastCompletedById);
    nextMember = otherMember ?? members.find((m) => m.id === chore.ownerId) ?? members[0];
  } else {
    const ownerMember = members.find((m) => m.id === chore.ownerId);
    nextMember = ownerMember ?? members[0];
  }

  const isCurrentUser = Boolean(currentUserId && nextMember.id === currentUserId);
  const label = isCurrentUser ? "Your turn" : `Turn: ${nextMember.name}`;

  return {
    memberId: nextMember.id,
    name: nextMember.name,
    isCurrentUser,
    label,
  };
}

export interface GroupedChores<T> {
  overdue: T[];
  dueSoon: T[];
  upToDate: T[];
  snoozed: T[];
  oneOff: T[];
}

/**
 * Groups chores into urgency categories, sorted by most urgent first.
 */
export function groupChoresByUrgency<T extends ChoreDecayInput>(
  choresList: T[],
  now: Date = new Date(),
): GroupedChores<T> {
  const overdue: { item: T; ratio: number }[] = [];
  const dueSoon: { item: T; ratio: number }[] = [];
  const upToDate: { item: T; ratio: number }[] = [];
  const snoozed: { item: T; due: number }[] = [];
  const oneOff: T[] = [];

  for (const chore of choresList) {
    const decay = calculateChoreDecay(chore, now);
    switch (decay.urgency) {
      case "overdue":
        overdue.push({ item: chore, ratio: decay.ratio });
        break;
      case "due-soon":
        dueSoon.push({ item: chore, ratio: decay.ratio });
        break;
      case "up-to-date":
        upToDate.push({ item: chore, ratio: decay.ratio });
        break;
      case "snoozed":
        snoozed.push({ item: chore, due: decay.dueDate?.getTime() ?? 0 });
        break;
      case "one-off":
        oneOff.push(chore);
        break;
    }
  }

  // Sort within urgency bands: highest decay ratio first
  overdue.sort((a, b) => b.ratio - a.ratio);
  dueSoon.sort((a, b) => b.ratio - a.ratio);
  upToDate.sort((a, b) => b.ratio - a.ratio);

  // Snoozed chores come back soonest-first.
  snoozed.sort((a, b) => a.due - b.due);

  return {
    overdue: overdue.map((e) => e.item),
    dueSoon: dueSoon.map((e) => e.item),
    upToDate: upToDate.map((e) => e.item),
    snoozed: snoozed.map((e) => e.item),
    oneOff,
  };
}

