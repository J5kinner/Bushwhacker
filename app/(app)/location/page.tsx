import { getHomeLocation, getMemberLocations } from "@/lib/queries";
import { getSetupIssue, getCurrentUserId } from "@/lib/household";
import { SetupNotice } from "@/components/db-notice";
import { LocationFrame } from "./location-frame";
import { LocationView } from "./location-view";

export default async function LocationPage() {
  const [members, home, setupIssue, currentUserId] = await Promise.all([
    getMemberLocations(),
    getHomeLocation(),
    getSetupIssue(),
    getCurrentUserId(),
  ]);

  return (
    <LocationFrame>
      <h1 className="sr-only">Location</h1>
      {setupIssue && (
        <div className="px-4 pt-4">
          <SetupNotice issue={setupIssue} />
        </div>
      )}
      <LocationView members={members} home={home} currentUserId={currentUserId} />
    </LocationFrame>
  );
}
