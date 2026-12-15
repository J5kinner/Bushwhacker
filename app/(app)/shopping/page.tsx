import {
  getHouseholdMembers,
  getShoppingItems,
  getShoppingCategories,
} from "@/lib/queries";
import { getCurrentUserId, getSetupIssue } from "@/lib/household";
import { SetupNotice } from "@/components/db-notice";
import { ShoppingList } from "./shopping-list";

export default async function ShoppingPage() {
  const [items, categories, members, currentUserId, setupIssue] = await Promise.all([
    getShoppingItems(),
    getShoppingCategories(),
    getHouseholdMembers(),
    getCurrentUserId(),
    getSetupIssue(),
  ]);
  // Rows say "Added by Olivia", so the list only needs each member's first name.
  const memberNames = Object.fromEntries(
    members.map((m) => [m.id, m.name.split(" ")[0]]),
  );

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Shopping</h1>
      {setupIssue && <SetupNotice issue={setupIssue} />}
      <ShoppingList
        initialItems={items}
        categories={categories.map((c) => c.name)}
        memberNames={memberNames}
        currentUserId={currentUserId}
      />
    </div>
  );
}
