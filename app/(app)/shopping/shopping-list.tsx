"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Minus, Plus, Trash2, ExternalLink } from "lucide-react";
import type { ShoppingItem } from "@/db/schema";
import { extractLink, displayDomain } from "@/lib/links";
import { guessCategory } from "@/lib/shopping-guess";
import { useKeyboardInset } from "@/lib/use-keyboard-inset";
import { findOnList, findRemembered, suggest, usuals, type RememberedItem } from "@/lib/shopping-memory";
import {
  MAX_QUANTITY,
  applyOps,
  clampQuantity,
  pendingCount,
  pruneConfirmed,
  type NewShoppingOp,
} from "@/lib/shopping-queue";
import { countRepeats, splitItems, splitTyping } from "@/lib/shopping-split";
import {
  changeShoppingQueue,
  enqueueShoppingOp,
  useShoppingQueue,
} from "@/lib/use-shopping-queue";
import { SHOPPING_SYNC_ERROR } from "@/components/shopping-sync";

const OTHER = "Other";

// Where the add-item bar rests when the keyboard is closed: clear of the fixed
// bottom nav (4rem) and of the home-indicator inset beneath it. The same
// expression pads the bottom of <main>, so the bar covers exactly its own
// height of list beyond what the page already reserves.
const BAR_RESTING_BOTTOM = "calc(4rem + env(safe-area-inset-bottom))";

// Breathing room between the last item and the top of the add bar.
const BAR_GAP = 8;

/**
 * The rendered height of an element in pixels, kept current as it grows and
 * shrinks — an error message appearing, or larger system text. 0 until the
 * first measurement lands, just after mount.
 */
function useElementHeight(ref: React.RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetHeight rather than the entry's contentRect: we want the border box,
    // since the bar's padding and top border occlude the list too.
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return height;
}

// Sort key for a category heading: the household's categories come first, in
// their configured order; any legacy free-text categories follow; "Other"
// (uncategorised) always sits last.
function categoryRank(name: string, categories: string[]): number {
  const defined = categories.indexOf(name);
  if (defined !== -1) return defined;
  if (name === OTHER) return Number.MAX_SAFE_INTEGER;
  return categories.length;
}

function groupByCategory(items: ShoppingItem[], categories: string[]) {
  const groups = new Map<string, ShoppingItem[]>();
  for (const item of items) {
    const key = item.category?.trim() || OTHER;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(item);
  }
  for (const group of groups.values()) {
    // Bought items sink to the bottom of their category so the unbought
    // items needing attention stay at the top.
    group.sort((a, b) => Number(a.checked) - Number(b.checked));
  }
  return [...groups.entries()].sort(([a], [b]) => {
    const rank = categoryRank(a, categories) - categoryRank(b, categories);
    return rank !== 0 ? rank : a.localeCompare(b);
  });
}

export function ShoppingList({
  initialItems,
  categories,
  memory,
  memberNames,
  currentUserId,
}: {
  initialItems: ShoppingItem[];
  categories: string[];
  /** What the household has added before, for suggestions and the remembered category. */
  memory: RememberedItem[];
  /** Member id to first name, for the "Added by" line. */
  memberNames: Record<string, string>;
  currentUserId: string | null;
}) {
  // Every change is an op in a queue kept in localStorage, replayed by
  // <ShoppingSync> in the app layout; the list on screen is the server's items
  // with that queue applied (see lib/shopping-queue.ts).
  const ops = useShoppingQueue(currentUserId);
  const items = useMemo(() => applyOps(initialItems, ops), [initialItems, ops]);
  const waiting = pendingCount(ops);
  const stalled = ops.some((o) => o.stalled && o.sent === undefined);
  const [name, setName] = useState("");
  // Set by focusing the item box, cleared once focus leaves the whole form, so
  // that moving on to a chip does not take the chip away.
  const [adding, setAdding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // A category chosen by hand, where "" is "Other"; null leaves it to the app.
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  // The row whose quantity and category panel is open.
  const [stepperId, setStepperId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardInset = useKeyboardInset();
  const barRef = useRef<HTMLDivElement>(null);
  const barHeight = useElementHeight(barRef);

  // Forget acknowledged ops once the server's items show them. Writes to
  // storage only, and only when something is confirmed, so it cannot loop.
  useEffect(() => {
    if (currentUserId) changeShoppingQueue(currentUserId, (cur) => pruneConfirmed(cur, initialItems));
  }, [currentUserId, initialItems, ops]);

  // An op the server kept refusing is dropped by the driver; say so here.
  useEffect(() => {
    const onError = (e: Event) =>
      setError((e as CustomEvent<string>).detail || "Something went wrong.");
    window.addEventListener(SHOPPING_SYNC_ERROR, onError);
    return () => window.removeEventListener(SHOPPING_SYNC_ERROR, onError);
  }, []);

  function enqueue(op: NewShoppingOp) {
    // Nobody to attribute the change to: the server would refuse it as well.
    if (!currentUserId) return;
    setError(null);
    enqueueShoppingOp(currentUserId, op);
  }

  // The remembered category is only a default: one that has since been removed
  // from Settings is not offered, because the select could not show it.
  function rememberedCategory(typed: string): string | undefined {
    const category = findRemembered(memory, typed)?.category;
    return category && categories.includes(category) ? category : undefined;
  }

  // Remembered, else guessed from the name; "" is "Other".
  function sortedCategory(typed: string): string {
    const { name: cleanName } = extractLink(typed);
    return (
      rememberedCategory(typed) ??
      rememberedCategory(cleanName) ??
      guessCategory(cleanName, categories) ??
      ""
    );
  }

  // A hand pick wins over the sorting, for a single item only.
  function categoryFor(typed: string): string {
    return pickedCategory ?? sortedCategory(typed);
  }

  // What is in the box, one entry per distinct item.
  const entries = countRepeats(splitItems(name));
  const several = entries.length > 1;
  const category = categoryFor(entries[0]?.name ?? "");

  function onNameChange(value: string) {
    setName(value);
    // A pick belongs to one item: forget it once the box is emptied or holds more.
    if (!value.trim() || countRepeats(splitItems(value)).length > 1) setPickedCategory(null);
  }

  // Replaces only the item being typed, keeping those before it.
  function onPickSuggestion(item: RememberedItem) {
    const { before } = splitTyping(name);
    setName(before ? `${before} ${item.name}` : item.name);
    setPickedCategory(null);
  }

  function showNotice(message: string) {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(null), 3000);
  }

  function setQuantity(item: ShoppingItem, quantity: number) {
    const next = Math.min(Math.max(quantity, 1), MAX_QUANTITY);
    if (next !== item.quantity) enqueue({ type: "quantity", id: item.id, quantity: next });
  }

  // Closes the panel as the row jumps to its new heading, rather than leaving
  // it open somewhere else on the screen.
  function moveToCategory(item: ShoppingItem, value: string) {
    const next = value || null;
    if (next === (item.category?.trim() || null)) return;
    setStepperId(null);
    enqueue({ type: "category", id: item.id, category: next });
  }

  // Adds `count` of one item. If it was already on the list, returns a notice
  // saying so.
  function addItem(
    raw: string,
    cat: string | null,
    { count = 1, picked = false } = {},
  ): string | undefined {
    // Same rule as the server: split any pasted product URL out of the text so
    // the optimistic row shows the clean name + chip straight away.
    const { name: cleanName, url } = extractLink(raw);
    if (!cleanName) return;
    // The same name already waiting to be bought is one line with a bigger
    // quantity, not a second line.
    const onList = findOnList(items, cleanName);
    const quantity = clampQuantity((onList?.quantity ?? 0) + count);
    enqueue({
      type: "add",
      raw,
      mergeInto: onList ? { id: onList.id, quantity } : undefined,
      count,
      picked,
      item: {
        id: crypto.randomUUID(),
        name: cleanName,
        category: cat,
        url,
        addedById: currentUserId,
        createdAt: new Date().toISOString(),
      },
    });
    if (onList) return `${onList.name} is already on the list — now ×${quantity}`;
  }

  // One notice for the whole line, so that one item's does not replace another's.
  function addSeveral() {
    const listed = entries.filter((e) =>
      addItem(e.name, sortedCategory(e.name) || null, { count: e.count }),
    ).length;
    const already = listed > 0 ? `, ${listed} already on the list` : "";
    showNotice(`Added ${entries.length} items${already}`);
  }

  function addSingle() {
    const [{ name: raw, count }] = entries;
    const message = addItem(raw, category || null, { count, picked: pickedCategory !== null });
    if (message) showNotice(message);
  }

  function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (entries.length === 0) return;
    if (several) addSeveral();
    else addSingle();
    setName("");
    setPickedCategory(null);
  }

  function onAddUsual(item: RememberedItem) {
    const message = addItem(item.name, categoryFor(item.name) || null);
    if (message) showNotice(message);
    // Its chip is about to go; do not let keyboard focus go with it.
    inputRef.current?.focus();
  }

  // Two-tap clear: the first tap arms a confirm state that disarms itself
  // after a beat, so a stray thumb can't wipe the bought list in one go.
  function onClearBought() {
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    if (!confirmClear) {
      setConfirmClear(true);
      confirmTimer.current = setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    setConfirmClear(false);
    enqueue({
      type: "clear",
      ids: items.filter((i) => i.checked).map((i) => i.id),
    });
  }

  // One chip row: usuals before anything is typed, suggestions after.
  const blank = !name.trim();
  const chips = blank ? (adding ? usuals(memory, items) : []) : suggest(memory, splitTyping(name).typing);
  const groups = groupByCategory(items, categories);
  const boughtCount = items.filter((i) => i.checked).length;

  return (
    <div>
      {waiting > 0 && stalled && (
        <p className="mb-3 inline-block rounded-full border border-black/10 px-3 py-1 text-xs text-zinc-500 dark:border-white/15">
          Offline · {waiting} change{waiting === 1 ? "" : "s"} waiting
        </p>
      )}
      {boughtCount > 0 && (
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm text-zinc-500">
            {boughtCount} bought
          </span>
          <button
            onClick={onClearBought}
            className={`rounded-lg px-2 py-1 text-sm font-medium ${
              confirmClear
                ? "text-red-600 dark:text-red-400"
                : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
            }`}
          >
            {confirmClear
              ? `Clear ${boughtCount} item${boughtCount === 1 ? "" : "s"}?`
              : "Clear bought"}
          </button>
        </div>
      )}
      {groups.length === 0 ? (
        <p className="mt-10 text-center text-sm text-zinc-500">
          Nothing on the list yet.
        </p>
      ) : (
        <div className="space-y-5">
          {groups.map(([cat, items]) => (
            <section key={cat}>
              <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                {cat}
              </h2>
              <ul className="divide-y divide-black/5 dark:divide-white/10">
                {items.map((item) => (
                  /*
                    The name wraps onto as many lines as it needs, so a long item
                    is always fully readable — a shopping list is useless if you
                    cannot tell which sourdough was meant.

                    Two details make that work in a 320px-wide viewport. The name
                    and its link chip share a `min-w-0 flex-1` column (the same
                    shape the chores and recipes lists use) so the name gets the
                    row's full width instead of competing with the chip for it.
                    And the row aligns to `items-start`, with the checkbox and
                    delete button each sized to one line-height, so both controls
                    stay pinned to the first line however tall the row grows.
                  */
                  <li key={item.id} className="flex items-start gap-3 py-2">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) =>
                        enqueue({ type: "check", id: item.id, checked: e.target.checked })
                      }
                      className="my-0.5 size-5 shrink-0 accent-current"
                      aria-label={`Mark ${item.name} as bought`}
                    />
                    <div className="min-w-0 flex-1">
                      {/*
                        Tapping the name (or the ×N badge inside it) opens the
                        quantity stepper and category picker. The name is the only
                        target an item at quantity 1 has, and it is the largest
                        one on the row.
                      */}
                      <button
                        type="button"
                        onClick={() =>
                          setStepperId(stepperId === item.id ? null : item.id)
                        }
                        aria-expanded={stepperId === item.id}
                        aria-label={`${item.name}, quantity ${item.quantity}, category ${item.category?.trim() || OTHER}. Change quantity or category`}
                        className={`block w-full text-left wrap-break-word text-base ${
                          item.checked ? "text-zinc-400 line-through" : ""
                        }`}
                      >
                        {item.name}
                        {item.quantity > 1 && (
                          <span className="ml-2 inline-block rounded-full bg-black/5 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                            ×{item.quantity}
                          </span>
                        )}
                      </button>
                      {stepperId === item.id && (
                        // The picker drops to its own line when the row is too narrow.
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center rounded-full border border-black/10 dark:border-white/15">
                            <button
                              type="button"
                              onClick={() => setQuantity(item, item.quantity - 1)}
                              disabled={item.quantity <= 1}
                              className="flex size-11 items-center justify-center rounded-full disabled:opacity-30"
                              aria-label={`One fewer ${item.name}`}
                            >
                              <Minus className="size-4" aria-hidden />
                            </button>
                            <span className="min-w-8 text-center text-sm tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => setQuantity(item, item.quantity + 1)}
                              disabled={item.quantity >= MAX_QUANTITY}
                              className="flex size-11 items-center justify-center rounded-full disabled:opacity-30"
                              aria-label={`One more ${item.name}`}
                            >
                              <Plus className="size-4" aria-hidden />
                            </button>
                          </div>
                          <select
                            value={item.category?.trim() || ""}
                            onChange={(e) => moveToCategory(item, e.target.value)}
                            className="h-11 min-w-0 flex-1 basis-32 rounded-lg border border-black/10 bg-transparent px-2 text-base outline-none focus:border-black/30 dark:border-white/15 dark:focus:border-white/40"
                            aria-label={`Category for ${item.name}`}
                          >
                            <option value="">{OTHER}</option>
                            {categories.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                            {/* A category since removed, or from before the list: still shown. */}
                            {item.category?.trim() && !categories.includes(item.category.trim()) && (
                              <option value={item.category.trim()}>{item.category.trim()}</option>
                            )}
                          </select>
                        </div>
                      )}
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open link for ${item.name}`}
                          className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full border border-black/10 px-2 py-0.5 text-xs text-zinc-600 hover:border-black/30 dark:border-white/15 dark:text-zinc-300 dark:hover:border-white/40"
                        >
                          <ExternalLink className="size-3 shrink-0" aria-hidden />
                          <span className="min-w-0 truncate">
                            {displayDomain(item.url)}
                          </span>
                        </a>
                      )}
                      {item.addedById && memberNames[item.addedById] && (
                        <span className="mt-0.5 block text-xs text-zinc-400">
                          Added by {memberNames[item.addedById]}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() =>
                        enqueue({ type: "delete", id: item.id })
                      }
                      className="flex h-6 shrink-0 items-center text-zinc-400 hover:text-red-500"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/*
        Spacer so every item — including the last one — can scroll clear of the
        fixed add bar and stay tappable.

        <main> already pads its bottom by the bar's resting offset (the nav band
        plus the home-indicator inset), so beyond that the bar occludes exactly
        its own height: a spacer of barHeight + a small gap is provably enough.

        Measured rather than hard-coded, because the bar is not a fixed height —
        it grows when an error message appears or the system text is larger, and
        a guess that fits an Android phone leaves the last row unreachable on an
        iPhone, where the inset is real. `h-36` covers the first paint, before
        the measurement lands.
      */}
      <div
        aria-hidden
        className="h-36"
        style={barHeight > 0 ? { height: barHeight + BAR_GAP } : undefined}
      />

      {/*
        The add-item bar is pinned to the bottom of the screen, just above the
        bottom nav, so adding items is always within thumb reach. While typing
        it lifts to sit above the on-screen keyboard (keyboardInset); when the
        keyboard is closed it rests above the nav (nav height + safe area).

        Mobile-first, overflow-safe form: the name (min-w-0 so it can shrink)
        shares a row with the Add button. Once something is typed, a small pill
        below shows where it will go. The native select lies invisibly over the
        whole pill, so the pill is only as wide as its text and still opens the
        phone's own picker. With several items typed, plain text takes its place.
      */}
      <div
        ref={barRef}
        className="fixed inset-x-0 z-30 mx-auto w-full max-w-md border-t border-black/10 bg-background/95 px-4 py-3 backdrop-blur dark:border-white/10"
        style={{
          bottom: keyboardInset > 0 ? keyboardInset : BAR_RESTING_BOTTOM,
        }}
      >
        {error && (
          <p className="mb-2 text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
        {notice && !error && (
          <p className="mb-2 text-sm text-zinc-500" role="status">
            {notice}
          </p>
        )}
        <form
          onSubmit={onAdd}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setAdding(false);
          }}
          className="space-y-2"
        >
          <div className="flex gap-2">
            <input
              ref={inputRef}
              value={name}
              onFocus={() => setAdding(true)}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder="Add items… milk, eggs"
              className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-3 py-2 text-base outline-none focus:border-black/30 dark:border-white/15 dark:focus:border-white/40"
              aria-label="Item name"
            />
            <button
              type="submit"
              className="flex shrink-0 items-center justify-center rounded-lg bg-foreground px-4 py-2 text-background"
              aria-label="Add item"
            >
              <Plus className="size-5" aria-hidden />
            </button>
          </div>
          {chips.length > 0 && (
            <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {chips.map((m) => (
                <li key={m.key} className="shrink-0">
                  <button
                    type="button"
                    // Keep focus in the name box, so the tap is not lost to the keyboard closing.
                    onPointerDown={(e) => e.preventDefault()}
                    // A usual is added at once; a suggestion only fills the box.
                    onClick={() => (blank ? onAddUsual(m) : onPickSuggestion(m))}
                    aria-label={blank ? `Add ${m.name}` : undefined}
                    className={`rounded-full border border-black/10 px-3 py-1.5 text-sm text-zinc-600 dark:border-white/15 dark:text-zinc-300 ${
                      blank ? "flex min-h-11 items-center gap-1" : ""
                    }`}
                  >
                    {blank && <Plus className="size-4 shrink-0" aria-hidden />}
                    {m.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {name.trim() && (
            <div className="flex h-11 items-center">
              {several ? (
                <p className="truncate px-4 text-sm text-zinc-500">
                  {entries.length} items, sorted for you
                </p>
              ) : (
                <div className="relative flex h-11 max-w-full items-center gap-1 rounded-full border border-black/10 px-4 text-sm text-zinc-600 focus-within:border-black/30 dark:border-white/15 dark:text-zinc-300 dark:focus-within:border-white/40">
                  <span aria-hidden className="truncate">
                    Goes in: {category || OTHER}
                  </span>
                  <ChevronDown className="size-4 shrink-0" aria-hidden />
                  <select
                    value={category}
                    onChange={(e) => setPickedCategory(e.target.value)}
                    className="absolute inset-0 w-full appearance-none text-base opacity-0"
                    aria-label="Goes in category"
                  >
                    <option value="">{OTHER}</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
