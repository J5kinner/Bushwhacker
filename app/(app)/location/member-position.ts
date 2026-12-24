import type { MemberLocation } from "@/lib/queries";
import type { Coordinates } from "@/lib/proximity";

// One colour per member, by place in the full (name-ordered) list, so each
// person keeps their colour even when the other stops sharing.
const MEMBER_COLOURS = ["#10b981", "#6366f1"] as const;

export function memberColour(members: MemberLocation[], userId: string): string {
  const index = members.findIndex((m) => m.userId === userId);
  return MEMBER_COLOURS[Math.max(0, index) % MEMBER_COLOURS.length];
}

/**
 * Where a member can be shown, or null when they cannot. A position stored
 * before sharing was switched off is never used: off means off.
 */
export function visiblePosition(member: MemberLocation): Coordinates | null {
  if (!member.sharing || member.latitude === null || member.longitude === null) {
    return null;
  }
  return { latitude: member.latitude, longitude: member.longitude };
}
