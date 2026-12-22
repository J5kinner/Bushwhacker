import { getHomeLocation, getMemberLocations } from "@/lib/queries";
import { getSetupIssue, getCurrentUserId } from "@/lib/household";
import { SetupNotice } from "@/components/db-notice";
import { LocationView } from "./location-view";

export default async function LocationPage() {
  const [members, home, setupIssue, currentUserId] = await Promise.all([
    getMemberLocations(),
    getHomeLocation(),
    getSetupIssue(),
    getCurrentUserId(),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Location</h1>
      {setupIssue && <SetupNotice issue={setupIssue} />}
      <LocationView members={members} home={home} currentUserId={currentUserId} />
    </div>
  );
}
