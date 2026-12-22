/**
 * Several items typed on one line ("milk, eggs, bread"): where one ends and the
 * next begins. Pure, so the add box can use one rule for adding, counting and
 * suggesting.
 */
import { extractLink } from "./links.ts";
import { nameKey } from "./shopping-memory.ts";

// A comma, unless it sits between two digits ("1,5 L milk", "1,000 napkins").
const SEPARATOR = /(?<!\d),|,(?!\d)/g;

/** Links can contain commas, so text with one in it is never split. */
function hasLink(text: string): boolean {
  return extractLink(text).url !== null;
}

/** The items typed, trimmed, with blanks dropped. */
export function splitItems(text: string): string[] {
  const parts = hasLink(text) ? [text] : text.split(SEPARATOR);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * The item still being typed (after the last separator), and everything before
 * it, separator included.
 */
export function splitTyping(text: string): { before: string; typing: string } {
  const last = hasLink(text) ? undefined : [...text.matchAll(SEPARATOR)].at(-1);
  const end = last ? last.index + 1 : 0;
  return { before: text.slice(0, end), typing: text.slice(end).trim() };
}

/** Each name once, as first typed and in that order, with how often it appeared. */
export function countRepeats(names: string[]): { name: string; count: number }[] {
  const found = new Map<string, { name: string; count: number }>();
  for (const name of names) {
    const key = nameKey(name);
    const entry = found.get(key);
    if (entry) entry.count += 1;
    else found.set(key, { name, count: 1 });
  }
  return [...found.values()];
}
