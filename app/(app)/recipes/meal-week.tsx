"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import type { Recipe } from "@/db/schema";
import type { HouseholdMember } from "@/lib/queries";
import {
  dayLabels,
  MEAL_SLOTS,
  SLOT_LABELS,
  type Meal,
  type MealChange,
} from "@/lib/meal-week";
import { saveMealDay } from "./meal-actions";
import { MealDaySheet } from "./meal-day-sheet";

function applyChanges(
  meals: Meal[],
  { date, changes }: { date: string; changes: MealChange[] },
): Meal[] {
  const untouched = meals.filter(
    (m) => m.date !== date || !changes.some((c) => c.slot === m.slot),
  );
  const set = changes.flatMap(({ slot, meal }) => (meal ? [{ date, slot, ...meal }] : []));
  return [...untouched, ...set];
}

/**
 * The week's meals as a sideways strip of days, above the saved recipes.
 * Its height is fixed, so the recipes below stay on screen.
 */
export function MealWeek({
  dates,
  initialMeals,
  recipes,
  members,
  currentUserId,
}: {
  /** Seven YYYY-MM-DD days, today first, as worked out on the server. */
  dates: string[];
  initialMeals: Meal[];
  recipes: Recipe[];
  members: HouseholdMember[];
  currentUserId: string | null;
}) {
  const [meals, dispatch] = useOptimistic(initialMeals, applyChanges);
  const [, startTransition] = useTransition();
  const [openDate, setOpenDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = dates[0];

  function cookLabel(cookId: string | null): string {
    if (cookId === null) return "Both";
    if (cookId === currentUserId) return "You";
    return members.find((m) => m.id === cookId)?.name ?? "Someone";
  }

  function onSave(date: string, changes: MealChange[]) {
    if (changes.length === 0) return;
    setError(null);
    startTransition(async () => {
      // Rolls itself back when the transition ends without new data from the server.
      dispatch({ date, changes });
      try {
        const result = await saveMealDay(date, changes);
        if (result) setError(result.error);
      } catch {
        setError("Couldn't save that meal. Check your connection and try again.");
      }
    });
  }

  return (
    <section aria-label="This week's meals" className="mb-4">
      <ul className="-mx-4 flex h-[156px] snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]">
        {dates.map((date) => {
          const label = dayLabels(date, today);
          const planned = MEAL_SLOTS.flatMap(
            (slot) => meals.find((m) => m.date === date && m.slot === slot) ?? [],
          );
          const spoken = planned.length
            ? planned
                .map((m) => {
                  const cook = cookLabel(m.cookId);
                  const who = cook === "Both" ? "both cooking" : `cooked by ${cook}`;
                  return `${SLOT_LABELS[m.slot]}: ${m.title}, ${who}`;
                })
                .join(". ")
            : "No meals planned";

          return (
            <li key={date} className="w-28 shrink-0 snap-start">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setOpenDate(date);
                }}
                aria-label={`${label.long}. ${spoken}.`}
                aria-haspopup="dialog"
                className={`flex size-full flex-col gap-1 overflow-hidden rounded-lg px-1.5 py-1.5 text-left -outline-offset-2 ${
                  date === today
                    ? "border-2 border-foreground"
                    : "border border-black/10 dark:border-white/15"
                }`}
              >
                <span className="text-xs font-semibold">{label.short}</span>
                {planned.map((meal) => (
                  <span key={meal.slot} className="block w-full min-w-0">
                    <span className="flex gap-1 text-[11px] leading-3.5 text-zinc-500 dark:text-zinc-400">
                      <span className="shrink-0">{SLOT_LABELS[meal.slot]} ·</span>
                      <span
                        className={`truncate ${
                          meal.cookId !== null && meal.cookId === currentUserId
                            ? "font-semibold text-emerald-700 dark:text-emerald-400"
                            : ""
                        }`}
                      >
                        {cookLabel(meal.cookId)}
                      </span>
                    </span>
                    <span className="block truncate text-sm leading-[18px]">{meal.title}</span>
                  </span>
                ))}
                {planned.length === 0 && (
                  <span className="flex w-full flex-1 items-center justify-center text-zinc-400">
                    <Plus className="size-6" aria-hidden />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {openDate && (
        <MealDaySheet
          key={openDate}
          heading={dayLabels(openDate, today).long}
          meals={meals.filter((m) => m.date === openDate)}
          recipes={recipes}
          members={members}
          currentUserId={currentUserId}
          onClose={() => setOpenDate(null)}
          onSave={(changes) => onSave(openDate, changes)}
        />
      )}
    </section>
  );
}
