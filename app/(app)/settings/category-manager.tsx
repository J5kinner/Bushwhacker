"use client";

import { useOptimistic, useState, useTransition } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import {
  addShoppingCategory,
  removeShoppingCategory,
  reorderShoppingCategories,
} from "../shopping/actions";

type Category = { id: string; name: string };

type Action =
  | { type: "add"; category: Category }
  | { type: "remove"; id: string }
  | { type: "reorder"; ids: string[] };

function reduce(categories: Category[], action: Action): Category[] {
  switch (action.type) {
    case "add":
      return [...categories, action.category];
    case "remove":
      return categories.filter((c) => c.id !== action.id);
    case "reorder": {
      // Mirrors the server: anything not listed goes last, in its old order.
      const rank = (c: Category) => {
        const i = action.ids.indexOf(c.id);
        return i === -1 ? action.ids.length : i;
      };
      return [...categories].sort((a, b) => rank(a) - rank(b));
    }
  }
}

export function CategoryManager({
  initialCategories,
}: {
  initialCategories: Category[];
}) {
  const [optimistic, dispatch] = useOptimistic(initialCategories, reduce);
  const [, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // A just-added category carries a made-up id until the server answers. An
  // order sent with it would drop that category to the bottom, so moving waits.
  const saving = optimistic.some(
    (c) => !initialCategories.some((saved) => saved.id === c.id),
  );

  function run(optimistic: Action, action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      dispatch(optimistic);
      try {
        await action();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    });
  }

  // The buttons are aria-disabled rather than disabled, so that focus is not
  // lost when a move takes a row to the top or bottom.
  function move(from: number, to: number) {
    if (saving || to < 0 || to >= optimistic.length) return;
    // Built from what is on screen, so a second tap before the first has saved
    // sends both moves.
    const ids = optimistic.map((c) => c.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    run({ type: "reorder", ids }, () => reorderShoppingCategories(ids));
  }

  function onAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    // Guard the duplicate here too so the optimistic row never flashes in for a
    // name the server will reject.
    if (optimistic.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
      setError("That category already exists.");
      return;
    }
    const temp: Category = { id: crypto.randomUUID(), name: trimmed };
    setName("");
    run({ type: "add", category: temp }, () => addShoppingCategory(trimmed));
  }

  return (
    <div>
      <p className="mb-3 text-sm text-zinc-500">
        The shopping list shows categories in this order, so match the way you
        walk the shop.
      </p>
      <form onSubmit={onAdd} className="mb-3 flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Add a category…"
          className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-3 py-2 text-base outline-none focus:border-black/30 dark:border-white/15 dark:focus:border-white/40"
          aria-label="New category name"
        />
        <button
          type="submit"
          className="flex shrink-0 items-center justify-center rounded-lg bg-foreground px-4 py-2 text-background"
          aria-label="Add category"
        >
          <Plus className="size-5" aria-hidden />
        </button>
      </form>

      {error && (
        <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {optimistic.length === 0 ? (
        <p className="text-sm text-zinc-500">No categories yet.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {optimistic.map((category, index) => (
            // Long names wrap rather than truncate, as on the shopping list.
            <li key={category.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 wrap-break-word text-base">
                {category.name}
              </span>
              <div className="flex shrink-0">
                <button
                  type="button"
                  onClick={() => move(index, index - 1)}
                  aria-disabled={saving || index === 0}
                  className="flex size-11 items-center justify-center text-zinc-400 hover:text-foreground aria-disabled:opacity-30"
                  aria-label={`Move ${category.name} up`}
                >
                  <ChevronUp className="size-5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => move(index, index + 1)}
                  aria-disabled={saving || index === optimistic.length - 1}
                  className="flex size-11 items-center justify-center text-zinc-400 hover:text-foreground aria-disabled:opacity-30"
                  aria-label={`Move ${category.name} down`}
                >
                  <ChevronDown className="size-5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    run({ type: "remove", id: category.id }, () =>
                      removeShoppingCategory(category.id),
                    )
                  }
                  className="flex size-11 items-center justify-center text-zinc-400 hover:text-red-500"
                  aria-label={`Remove ${category.name}`}
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
