"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import type { Recipe } from "@/db/schema";
import type { HouseholdMember } from "@/lib/queries";
import { useKeyboardInset } from "@/lib/use-keyboard-inset";
import {
  diffDay,
  MAX_MEAL_TITLE,
  MEAL_SLOTS,
  SLOT_LABELS,
  type DayDraft,
  type Meal,
  type MealChange,
  type MealDetails,
  type MealSlot,
} from "@/lib/meal-week";

const MAX_SUGGESTIONS = 5;

/** Saved recipes whose title contains what has been typed; the newest few when it is empty. */
function matchRecipes(recipes: Recipe[], text: string): Recipe[] {
  const query = text.trim().toLowerCase();
  return recipes
    .filter((r) => r.title.toLowerCase().includes(query))
    .slice(0, MAX_SUGGESTIONS);
}

/**
 * Bottom sheet for planning one day's three meals.
 * The draft is taken once, when it mounts, so the caller keys it by date.
 */
export function MealDaySheet({
  heading,
  meals,
  recipes,
  members,
  currentUserId,
  onClose,
  onSave,
}: {
  heading: string;
  meals: Meal[];
  recipes: Recipe[];
  members: HouseholdMember[];
  currentUserId: string | null;
  onClose: () => void;
  onSave: (changes: MealChange[]) => void;
}) {
  const keyboardInset = useKeyboardInset();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new meal is cooked by whoever is adding it, until they say otherwise.
  const emptyMeal: MealDetails = { title: "", recipeId: null, cookId: currentUserId };

  // What the sheet opened with: saving compares against this, not against newer server data.
  const [opened] = useState(
    () =>
      Object.fromEntries(
        MEAL_SLOTS.map((slot) => {
          const meal = meals.find((m) => m.slot === slot);
          return [
            slot,
            meal
              ? { title: meal.title, recipeId: meal.recipeId, cookId: meal.cookId }
              : emptyMeal,
          ];
        }),
      ) as DayDraft,
  );
  const [draft, setDraft] = useState(opened);
  const [focused, setFocused] = useState<MealSlot | null>(null);

  const cooks: { id: string | null; label: string }[] = [
    ...members
      .map((m) => ({ id: m.id, label: m.id === currentUserId ? "You" : m.name }))
      .sort((a, b) => Number(b.id === currentUserId) - Number(a.id === currentUserId)),
    { id: null, label: "Both" },
  ];

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Lock body scroll while open
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  // Escape key closes sheet
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function update(slot: MealSlot, patch: Partial<MealDetails>) {
    setDraft((d) => ({ ...d, [slot]: { ...d[slot], ...patch } }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave(diffDay(opened, draft));
    onClose();
  }

  return (
    <div className="fixed inset-0 z-40">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/40"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Meals for ${heading}`}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex w-full max-w-md flex-col rounded-t-2xl bg-background shadow-xl"
        style={{
          bottom: keyboardInset,
          maxHeight: `min(88dvh, calc(100dvh - ${keyboardInset}px - 1rem))`,
        }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-4 py-2 dark:border-white/15">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold outline-none"
          >
            {heading}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-11 items-center justify-center rounded-full text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
          <div className="min-h-0 space-y-5 overflow-y-auto px-4 py-3">
            {MEAL_SLOTS.map((slot) => {
              const meal = draft[slot];
              const linked = recipes.find((r) => r.id === meal.recipeId);
              const suggestions =
                focused === slot && !meal.recipeId ? matchRecipes(recipes, meal.title) : [];

              return (
                <div
                  key={slot}
                  onFocus={(e) => {
                    if (e.target instanceof HTMLInputElement) setFocused(slot);
                  }}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                      setFocused((f) => (f === slot ? null : f));
                    }
                  }}
                >
                  <label
                    htmlFor={`meal-${slot}`}
                    className="mb-1 block text-sm font-medium"
                  >
                    {SLOT_LABELS[slot]}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id={`meal-${slot}`}
                      value={meal.title}
                      // Changing the text means it is no longer that recipe.
                      onChange={(e) => update(slot, { title: e.target.value, recipeId: null })}
                      maxLength={MAX_MEAL_TITLE}
                      placeholder="Not planned"
                      autoComplete="off"
                      className="min-h-11 w-full min-w-0 rounded-lg border border-black/10 bg-transparent px-3 py-2 text-base outline-none focus:border-black/30 dark:border-white/15 dark:focus:border-white/40"
                    />
                    {meal.title && (
                      <button
                        type="button"
                        onClick={() => update(slot, emptyMeal)}
                        aria-label={`Clear ${SLOT_LABELS[slot].toLowerCase()}`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-black/10 text-zinc-500 dark:border-white/15"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>

                  {suggestions.length > 0 && (
                    <ul
                      aria-label={`Saved recipes for ${SLOT_LABELS[slot].toLowerCase()}`}
                      className="mt-1 divide-y divide-black/5 rounded-lg border border-black/10 dark:divide-white/10 dark:border-white/15"
                    >
                      {suggestions.map((recipe) => (
                        <li key={recipe.id}>
                          <button
                            type="button"
                            // Keeps the input focused, so the list is still there to be tapped.
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={() =>
                              update(slot, {
                                title: recipe.title.slice(0, MAX_MEAL_TITLE).trim(),
                                recipeId: recipe.id,
                              })
                            }
                            className="block min-h-11 w-full truncate px-3 py-2 text-left text-sm"
                          >
                            {recipe.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {linked && (
                    <div className="mt-1">
                      <p className="wrap-break-word text-sm text-zinc-600 dark:text-zinc-400">
                        {linked.title}
                      </p>
                      <a
                        href={linked.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 text-sm underline"
                      >
                        <ExternalLink className="size-4" aria-hidden />
                        Open recipe
                      </a>
                    </div>
                  )}

                  {meal.title.trim() && (
                    <div
                      role="group"
                      aria-label={`Who's cooking ${SLOT_LABELS[slot].toLowerCase()}?`}
                      className="mt-2"
                    >
                      <p className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                        Who&apos;s cooking?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {cooks.map((cook) => {
                          const active = meal.cookId === cook.id;
                          return (
                            <button
                              key={cook.id ?? "both"}
                              type="button"
                              onClick={() => update(slot, { cookId: cook.id })}
                              aria-pressed={active}
                              className={`min-h-11 min-w-16 max-w-full truncate rounded-full border px-4 text-sm font-medium transition-colors ${
                                active
                                  ? "border-foreground bg-foreground text-background"
                                  : "border-black/10 dark:border-white/15"
                              }`}
                            >
                              {cook.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div
            className="flex shrink-0 justify-end gap-2 border-t border-black/10 px-4 pt-3 dark:border-white/15"
            style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
          >
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-lg px-4 text-sm font-medium text-zinc-600 hover:bg-black/5 dark:text-zinc-400 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-11 rounded-lg bg-foreground px-6 text-sm font-medium text-background hover:opacity-90"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
