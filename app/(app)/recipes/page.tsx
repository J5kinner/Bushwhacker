import { connection } from "next/server";
import {
  getHouseholdMembers,
  getHouseholdTimezone,
  getMealPlans,
  getRecipes,
} from "@/lib/queries";
import { getCurrentUserId, getSetupIssue } from "@/lib/household";
import { todayInTimeZone, weekDates } from "@/lib/meal-week";
import { SetupNotice } from "@/components/db-notice";
import { MealWeek } from "./meal-week";
import { RecipesList } from "./recipes-list";

/** The seven days from today in the household's timezone, and what is planned on them. */
async function getMealWeek() {
  // "Today" must be the day of the request, never of the prerender.
  await connection();
  const dates = weekDates(todayInTimeZone(await getHouseholdTimezone(), new Date()));
  const meals = await getMealPlans(dates[0], dates[dates.length - 1]);
  return { dates, meals };
}

export default async function RecipesPage() {
  const [recipes, setupIssue, members, currentUserId, week] = await Promise.all([
    getRecipes(),
    getSetupIssue(),
    getHouseholdMembers(),
    getCurrentUserId(),
    getMealWeek(),
  ]);

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Recipes</h1>
      {setupIssue && <SetupNotice issue={setupIssue} />}
      <MealWeek
        dates={week.dates}
        initialMeals={week.meals}
        recipes={recipes}
        members={members}
        currentUserId={currentUserId}
      />
      <RecipesList initialRecipes={recipes} />
    </div>
  );
}
